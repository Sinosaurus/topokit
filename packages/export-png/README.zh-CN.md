# @kaiyangjs/export-png

[English](./README.md) | 简体中文

> 面向万级拓扑大图的流式分块 PNG 导出器，采用单 zlib 流编码与 pHYs DPI 元数据写入，防止高清大图导出 OOM。

## 安装

```bash
pnpm add @kaiyangjs/export-png
```

## 基本用法

```ts
import { encodeTiledRgbaToPng } from '@kaiyangjs/export-png';
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
