# Kaiyang Documentation Site

English | [简体中文](./README.zh-CN.md)

Built with **VitePress** and [`vitepress-theme-nova`](https://github.com/Sinosaurus/vitepress-theme-nova).

## Local Development

Install dependencies from the repository root and run:

```bash
# Install documentation dependencies (including vitepress and vitepress-theme-nova)
pnpm install

# Start the local dev server
pnpm run docs:dev

# Build the static site
pnpm run docs:build

# Preview the production build
pnpm run docs:preview
```

> If your network requires a mirror or SSH access to fetch GitHub dependencies, replace `vitepress-theme-nova` in `apps/docs/package.json` with a local path or an internal npm registry version.
