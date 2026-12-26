# Kaiyang 文档站点

[English](./README.md) | 简体中文

本站基于 **VitePress** 与 [`vitepress-theme-nova`](https://github.com/Sinosaurus/vitepress-theme-nova) 构建。

## 本地启动

在仓库根目录安装依赖后运行：

```bash
# 安装文档站点依赖（包含 vitepress 与 vitepress-theme-nova）
pnpm install

# 启动本地开发服务器
pnpm run docs:dev

# 构建静态站点
pnpm run docs:build

# 预览构建产物
pnpm run docs:preview
```

> 若网络环境需要镜像或 SSH 拉取 GitHub 依赖，可将 `apps/docs/package.json` 中的 `vitepress-theme-nova` 改为本地路径或内部 npm 源版本号。
