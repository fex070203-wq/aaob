# An Archive of Becoming — 公开浏览 / 私人编辑

## 权限设计

- 访客：可查看时间轴、2027 月历、公开信件与公开照片；所有编辑入口隐藏。
- 管理员：指定邮箱登录后，可编辑时间轴、日历、信件与照片。
- 私人信笺：存放在独立的 `archive_private` 表；匿名访客没有读取权限，标题和正文都不会下发给访客。
- 公开信件：只把明确标记为「公开」的信件写入 `archive_public.public_letters`。
- 写入权限由 Supabase Auth + PostgreSQL RLS 验证，不依赖前端隐藏按钮。

## 需要的文件

把以下文件放在 GitHub 仓库根目录：

- `index.html`
- `style.css`
- `script.js`
- `supabase-config.js`
- `cloud-access.js`

Cloudflare Pages：Framework preset 选 `None`，Build command 留空，Build output directory 填 `.`。

## 一次性配置

1. 在 Supabase 创建一个项目。
2. 在 Authentication → Users 中邀请/创建你自己的管理员邮箱用户，并完成邮箱验证。不要开放公开注册。
3. 在 Project Settings → API 中复制 Project URL 和 anon/publishable key。
4. 修改 `supabase-config.js`：填写 `url`、`anonKey` 和 `adminEmail`。
5. 打开 Supabase SQL Editor，把 `supabase-schema.sql` 中所有 `YOUR_ADMIN_EMAIL@example.com` 替换成同一个管理员邮箱，再执行整段 SQL。
6. 将五个项目文件提交到 GitHub，等待 Cloudflare Pages 自动部署。
7. 访问网站，点击「管理员登录」，使用 Supabase Authentication 中创建的邮箱和密码登录。

## 重要安全说明

- `anonKey` 是 Supabase 设计为可放在浏览器中的公开 key；安全边界是 RLS。绝对不要把 `service_role` / secret key 放入任何前端文件。
- 管理员邮箱必须在 `supabase-config.js` 与 SQL policy 中完全一致。
- `archive_private` 不向 anon 授予 SELECT 权限。不要把私人信件放进 `archive_public`。
- 当前照片桶为公开读取：适合时间轴和日历中的公开照片。不要上传希望保密的照片；如需私人照片，下一步应另建 private bucket 并使用短时 signed URL。
- 私人信件改为管理员登录后查看，不再使用前端密码。旧版前端密码并不具备真正的保密能力。
- 首次管理员登录且云端表为空时，代码会尝试把当前浏览器 localStorage 中的旧记录迁移到云端。迁移前请保留原始备份。
- `localStorage` 只作为首次迁移来源，不再作为云端保存的最终位置。

## 更新方式

编辑任一文件后提交到 GitHub 连接的生产分支（通常是 `main`），Cloudflare Pages 会自动重新部署。文字、信件和日历内容则在网站管理员登录后编辑并直接保存到 Supabase，不需要每次改代码或重新部署。
