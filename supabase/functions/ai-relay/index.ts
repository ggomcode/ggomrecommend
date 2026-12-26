// AI 중계 (Supabase Edge Function "ai-relay")
//  · 브라우저는 AI 키를 갖지 않고 이 함수만 부른다. 키는 Supabase 비밀값 OPENAI_API_KEY, GEMINI_API_KEY 에만 둔다.
//  · OpenAI(서류 판독): 합불 허용 목록의 선생님·관리자 (kcue_is_staff)
//  · Gemini(꼼스탯 AI 분석): 관리자만 (ggs_is_admin)
//  · 정해 둔 주소로만 보내고, 받은 답은 상태 코드까지 그대로 돌려준다.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'x-relay-refused',
}

// 이 함수가 거절한 답 (AI 서비스의 답과 구별하도록 x-relay-refused 를 붙임)
const refuse = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'x-relay-refused': '1' },
  })

const ROUTES = {
  gemini: {
    gate: 'ggs_is_admin',
    path: /^models(\?pageSize=\d{1,4})?$|^models\/[A-Za-z0-9.\-]+:generateContent$/,
    secret: 'GEMINI_API_KEY',
    url: (p: string) => `https://generativelanguage.googleapis.com/v1beta/${p}`,
    sign: (key: string) => ({ 'x-goog-api-key': key }),
  },
  openai: {
    gate: 'kcue_is_staff',
    path: /^chat\/completions$/,
    secret: 'OPENAI_API_KEY',
    url: (p: string) => `https://api.openai.com/v1/${p}`,
    sign: (key: string) => ({ Authorization: `Bearer ${key}` }),
  },
} as const

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return refuse(405, '허용되지 않은 요청입니다.')

  let ask: { target?: string; path?: string; method?: string; payload?: unknown }
  try {
    ask = await req.json()
  } catch {
    return refuse(400, '요청 형식이 잘못되었습니다.')
  }

  const route = ROUTES[ask.target as keyof typeof ROUTES]
  const path = String(ask.path ?? '')
  if (!route || !route.path.test(path)) return refuse(400, '허용되지 않은 AI 요청입니다.')

  // 부른 사람 확인: 로그인한 사용자 토큰으로 서버 함수에 묻는다 (anon 이면 false)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: allowed, error } = await db.rpc(route.gate)
  if (error || allowed !== true) return refuse(403, 'AI 기능은 허가된 선생님·관리자만 쓸 수 있습니다. 다시 로그인해 보세요.')

  const key = Deno.env.get(route.secret)
  if (!key) return refuse(503, `서버에 ${route.secret} 가 설정되지 않았습니다. 관리자에게 알려 주세요.`)

  const isGet = ask.method === 'GET'
  const upstream = await fetch(route.url(path), {
    method: isGet ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...route.sign(key) },
    body: isGet ? undefined : JSON.stringify(ask.payload ?? {}),
  })

  return new Response(upstream.body, {
    status: upstream.status,
    headers: { ...CORS, 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json' },
  })
})
