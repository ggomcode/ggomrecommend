import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Actions 환경에서는 저장소 이름(ggomrecommend 또는 pogokrecommend)을 자동 감지
const repoName = process.env.GITHUB_REPOSITORY ? process.env.GITHUB_REPOSITORY.split('/')[1] : null
const basePath = process.env.VITE_BASE_PATH || (repoName ? `/${repoName}/` : '/ggomrecommend/')

export default defineConfig({
  base: basePath,
  plugins: [
    vue(),
    // 꼼스카(ggomsca)는 React 앱이므로 sca/ 폴더의 .jsx 파일에만 React 변환을 적용
    react({ include: /[\\/]sca[\\/].*\.jsx$/ }),
    tailwindcss(),
    {
      name: 'redirect-base-middleware',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const cleanBase = basePath.replace(/\/$/, '')
          if (req.url === cleanBase) {
            res.writeHead(302, { Location: basePath })
            res.end()
            return
          }
          // 꼼스카: /sca 처럼 끝 슬래시 없이 들어오면 /sca/ 로 보내 React 앱(sca/index.html)이 열리게 함
          const scaMatch = req.url && req.url.match(new RegExp(`^${cleanBase}/sca(\\?.*)?$`))
          if (scaMatch) {
            res.writeHead(302, { Location: `${cleanBase}/sca/${scaMatch[1] || ''}` })
            res.end()
            return
          }
          if (req.url && !req.url.startsWith(cleanBase) && !req.url.startsWith('/@') && !req.url.startsWith('/node_modules') && !req.url.includes('.')) {
            res.writeHead(302, { Location: cleanBase + req.url })
            res.end()
            return
          }
          next()
        })
      }
    }
  ],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        sca: 'sca/index.html', // 꼼스카 → 배포 주소 /<저장소명>/sca/
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
})
