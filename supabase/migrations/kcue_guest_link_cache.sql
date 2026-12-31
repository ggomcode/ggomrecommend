-- =====================================================================
-- 통계 Secret 링크 동시 접속 개선
--  · 문제: kcue_guest_stat_rows 가 부를 때마다 kcue_private.guest_link_for_app 이
--          링크 기록 한 줄(guest_links)을 고쳐서, 같은 링크로 동시에 들어오면 줄을 서서 기다림
--  · 해결: 한 번 확인한 링크는 2분 동안 '확인 결과'를 따로 기억해 두고 바로 씀
--          (2분이 지나면 원래 함수로 다시 확인 → 기록 줄은 2분에 한 번만 고쳐짐)
--  · 링크 주소·만료일·확인 방식은 그대로. 원래 함수(guest_link_for_app)는 건드리지 않음
--  · 관리자가 링크를 끄거나 바꾸면, 최대 2분 뒤부터 막힘
--  · 두 DB(ggomrecommend, pogokrecommend) 모두 실행
-- =====================================================================

-- 1. 확인 결과 보관 (토큰 자체가 아니라 sha256 값만 저장)
create table if not exists kcue_private.guest_link_cache (
  token_hash      bytea primary key,
  link_id         uuid,
  link_module     text not null,
  link_expires_at timestamptz,
  checked_at      timestamptz not null default now()
);
alter table kcue_private.guest_link_cache enable row level security;
revoke all on table kcue_private.guest_link_cache from public, anon, authenticated;

-- 2. 기억해 둔 결과가 2분 이내·만료 전이면 바로 돌려주고, 아니면 원래 함수로 확인
create or replace function kcue_private.guest_link_for_app_cached(
  p_token text,
  out link_id uuid, out link_module text, out link_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash bytea;
  c      record;
begin
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 4096 then
    raise exception 'invalid guest link' using errcode = '42501';
  end if;

  v_hash := sha256(convert_to(p_token, 'UTF8'));

  select * into c from kcue_private.guest_link_cache where token_hash = v_hash;
  if found
     and c.checked_at > now() - interval '2 minutes'
     and (c.link_expires_at is null or c.link_expires_at > now()) then
    link_id := c.link_id;
    link_module := c.link_module;
    link_expires_at := c.link_expires_at;
    return;
  end if;

  -- 원래 확인 (만료·회수면 여기서 오류가 나고, 기억하지 않음)
  select g.link_id, g.link_module, g.link_expires_at
    into link_id, link_module, link_expires_at
    from kcue_private.guest_link_for_app(p_token) g;

  insert into kcue_private.guest_link_cache (token_hash, link_id, link_module, link_expires_at, checked_at)
  values (v_hash, link_id, link_module, link_expires_at, now())
  on conflict (token_hash) do update
    set link_id = excluded.link_id,
        link_module = excluded.link_module,
        link_expires_at = excluded.link_expires_at,
        checked_at = excluded.checked_at;

  -- 오래된 기록 정리 (하루 넘은 것)
  delete from kcue_private.guest_link_cache where checked_at < now() - interval '1 day';
end;
$$;
revoke execute on function kcue_private.guest_link_for_app_cached(text) from public, anon, authenticated;

-- 3. 통계 행: 위 함수로 링크 확인 (나머지는 기존과 같음, 권한도 그대로 유지됨)
create or replace function public.kcue_guest_stat_rows(p_token text, p_year text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link record;
  c      record;
begin
  select * into v_link from kcue_private.guest_link_for_app_cached(p_token);
  if p_year is null or p_year !~ '^[0-9]{4}$' then raise exception 'invalid year'; end if;
  select * into c from kcue_private.stat_cache where year = p_year and audience = v_link.link_module;
  if c.year is null then
    return jsonb_build_object('year', p_year, 'ready', false, 'module', v_link.link_module, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('year', p_year, 'ready', true, 'module', v_link.link_module,
                            'built_at', c.built_at, 'row_count', c.row_count,
                            'results_updated_at', kcue_private.results_updated_at(p_year), 'rows', c.rows);
end;
$$;

-- 확인용: 아래가 1줄 나오면 적용 완료
-- select proname from pg_proc where proname = 'guest_link_for_app_cached';
