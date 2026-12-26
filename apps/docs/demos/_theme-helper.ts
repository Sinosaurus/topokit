import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef } from 'vue';
import type { TopoDocument } from '@kaiyangjs/core';

function readDomDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function readDomIsEn(): boolean {
  if (typeof document !== 'undefined') {
    const lang = (document.documentElement.lang || '').toLowerCase();
    if (lang.startsWith('en')) return true;
    if (lang.startsWith('zh')) return false;
  }
  if (typeof window !== 'undefined') {
    const path = window.location.pathname || '';
    if (path === '/en' || path.startsWith('/en/') || path.includes('/en/')) return true;
  }
  return false;
}

const ITNET_EN_LABEL_MAP: Record<string, string> = {
  数据中心核心网与安全边界拓扑: 'Data Center Core Network & Security Perimeter',
  '核心出口路由-01': 'Core WAN Router-01',
  '边界防火墙-主': 'Edge Firewall-Primary',
  '边界防火墙-备': 'Edge Firewall-Standby',
  '核心交换机-A': 'Core Switch-A',
  '核心交换机-B': 'Core Switch-B',
  'K8s 计算节点-01': 'K8s Compute-01',
  'K8s 计算节点-02': 'K8s Compute-02',
  '主数据库集群-01': 'Primary DB Cluster-01',
  HRP心跳主: 'HRP Heartbeat Primary',
  HRP心跳备: 'HRP Heartbeat Standby',
  双机热备防火墙组: 'HA Firewall Group',
  '核心 M-LAG 交换矩阵': 'Core M-LAG Fabric',
  容器计算资源池: 'K8s Compute Pool',
  'IP 网段分区': 'IP Subnet Zones',
  未分配网段: 'Unassigned Subnet',
  设备类型分区: 'Device Type Zones',
  交换机区: 'Switches',
  路由器区: 'Routers',
  防火墙区: 'Firewalls',
  计算节点区: 'Compute Nodes',
  安全域分区: 'Security Domains',
  互联网边界域: 'Internet Border',
  'DMZ 隔离域': 'DMZ Zone',
  核心交换域: 'Core Fabric',
  生产业务域: 'Production App',
};

/**
 * 在英文文档模式下将预设 IT 网络拓扑文档中的中文节点/分组/连线/分区标签映射为英文。
 */
export function localizeDemoDoc<T extends TopoDocument>(doc: T, isEn = readDomIsEn()): T {
  if (!isEn) return doc;
  const mapLabel = (s?: string) => (s && ITNET_EN_LABEL_MAP[s] ? ITNET_EN_LABEL_MAP[s] : s);
  return {
    ...doc,
    meta: {
      ...doc.meta,
      title: mapLabel(doc.meta.title) ?? doc.meta.title,
    },
    graph: {
      ...doc.graph,
      nodes: doc.graph.nodes.map((n) => ({
        ...n,
        label: mapLabel(n.label),
      })),
      edges: doc.graph.edges.map((e) => ({
        ...e,
        label: mapLabel(e.label),
      })),
    },
    groups: doc.groups.map((g) => ({
      ...g,
      label: mapLabel(g.label) ?? g.label,
    })),
    zoneDimensions: doc.zoneDimensions.map((zd) => {
      const rawLabels = zd.resolver.params?.labels as Record<string, string> | undefined;
      const mappedLabels = rawLabels
        ? Object.fromEntries(Object.entries(rawLabels).map(([k, v]) => [k, mapLabel(v) ?? v]))
        : undefined;
      return {
        ...zd,
        label: mapLabel(zd.label) ?? zd.label,
        otherZoneLabel: mapLabel(zd.otherZoneLabel),
        resolver: mappedLabels
          ? {
              ...zd.resolver,
              params: {
                ...zd.resolver.params,
                labels: mappedLabels,
              },
            }
          : zd.resolver,
      };
    }),
  };
}

/**
 * 同步宿主页面（VitePress 文档页或 @vue/repl 预览 iframe）语言设置。
 * 不依赖 vitepress 运行时 API，可在独立预览沙盒中直接运行。
 */
export function useDemoLocale(): {
  isEn: ComputedRef<boolean>;
  topoLocale: ComputedRef<'en-US' | 'zh-CN'>;
  L: (zh: string, en: string) => string;
} {
  const enRef = ref<boolean>(readDomIsEn());
  let observer: MutationObserver | null = null;
  const sync = () => {
    enRef.value = readDomIsEn();
  };

  onMounted(() => {
    sync();
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(sync);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang'],
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('popstate', sync);
    }
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('popstate', sync);
    }
  });

  const isEn = computed(() => enRef.value);
  const topoLocale = computed<'en-US' | 'zh-CN'>(() => (enRef.value ? 'en-US' : 'zh-CN'));
  const L = (zh: string, en: string) => (enRef.value ? en : zh);
  return { isEn, topoLocale, L };
}

/**
 * 同步宿主页面（VitePress 文档页或 @vue/repl 预览 iframe）明暗主题与语言设置。
 * 不依赖 vitepress 运行时 API，可在独立预览沙盒中直接运行。
 */
export function useDemoTheme(): {
  isDark: ComputedRef<boolean>;
  topoTheme: ComputedRef<'dark' | 'light'>;
  isEn: ComputedRef<boolean>;
  topoLocale: ComputedRef<'en-US' | 'zh-CN'>;
  L: (zh: string, en: string) => string;
  localizeDoc: <T extends TopoDocument>(doc: T) => T;
} {
  const darkRef = ref<boolean>(readDomDark());
  const { isEn, topoLocale, L } = useDemoLocale();
  let observer: MutationObserver | null = null;

  onMounted(() => {
    darkRef.value = readDomDark();
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        darkRef.value = readDomDark();
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
  });

  const isDark = computed(() => darkRef.value);
  const topoTheme = computed<'dark' | 'light'>(() => (darkRef.value ? 'dark' : 'light'));
  const localizeDoc = <T extends TopoDocument>(doc: T): T => localizeDemoDoc(doc, isEn.value);
  return { isDark, topoTheme, isEn, topoLocale, L, localizeDoc };
}
