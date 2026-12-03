# Сайт + бэкенд на Vercel

- `public/index.html` сайт
- `api/[...path].js` бэкенд: регистрация, вход, чат с Gemini (адреса `/api/register`, `/api/login`, `/api/me`, `/api/chat`, `/api/health`)
- `vercel.json`, `package.json` настройки

## Шаги
1. Загрузите содержимое этой папки на GitHub (в корне репозитория должны лежать `api`, `public`, `package.json`, `vercel.json`).
2. vercel.com > Add New > Project > выберите репозиторий. Framework Preset: Other. Build Command и Output оставьте как есть (выход берётся из vercel.json). Нажмите Deploy.
3. Подключите базу: в проекте откройте Storage (или Marketplace) > Upstash Redis > Create > Connect Project. Переменные базы добавятся сами.
4. Settings > Environment Variables, добавьте для Production, Preview и Development:
   - `GEMINI_API_KEY` ключ из aistudio.google.com/apikey
   - `JWT_SECRET` любая длинная случайная строка (от 20 символов)
5. Deployments > три точки у последнего деплоя > Redeploy. Переменные подхватываются только новым деплоем.
6. Откройте адрес `https://имя.vercel.app`, нажмите на кружок в шапке и зарегистрируйтесь.

## Через консоль
```
npm i -g vercel
vercel login
cd vercel-site
vercel link
vercel env add GEMINI_API_KEY
vercel env add JWT_SECRET
vercel --prod
```
Базу Upstash всё равно подключите в панели (шаг 3). Локально: `vercel env pull` и `vercel dev`.
