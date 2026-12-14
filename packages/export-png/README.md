# @nova-cbb/topo-export-png

> 面向万级拓扑大图的流式分块 PNG 导出器，采用单 zlib 流编码与 pHYs DPI 元数据写入，防止高清大图导出 OOM。

## 安装

```bash
pnpm add @nova-cbb/topo-export-png
```

## 基本用法

```ts
import { encodeTiledRgbaToPng } from '@nova-cbb/topo-export-png';
```

## 环境要求

- Node.js `>= 20.0.0`
- 现代浏览器（Chrome `>= 90`）

## License

[MIT](./LICENSE) © 2026 Nova CBB Team
