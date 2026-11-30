export interface IconEntry {
  name: string;
  cnName: string;
  icon: string;
}

export interface IconCategory {
  name: string;
  color: string;
  icons: IconEntry[];
}

export interface FlattenedIconEntry extends IconEntry {
  category: string;
  categoryName: string;
  categoryColor: string;
}

export const ICON_CATEGORIES: Record<string, IconCategory> = {
  common: {
    name: '常用',
    color: '#18a058',
    icons: [
      { name: 'add', cnName: '添加', icon: 'carbon:add' },
      { name: 'edit', cnName: '编辑', icon: 'carbon:edit' },
      { name: 'delete', cnName: '删除', icon: 'carbon:delete' },
      { name: 'save', cnName: '保存', icon: 'carbon:save' },
      { name: 'close', cnName: '关闭', icon: 'carbon:close' },
      { name: 'search', cnName: '搜索', icon: 'carbon:search' },
      { name: 'refresh', cnName: '刷新', icon: 'carbon:renew' },
      { name: 'settings', cnName: '设置', icon: 'carbon:settings' },
      { name: 'user', cnName: '用户', icon: 'carbon:user' },
      { name: 'home', cnName: '首页', icon: 'carbon:home' },
      { name: 'dashboard', cnName: '仪表板', icon: 'carbon:dashboard' },
      { name: 'notification', cnName: '通知', icon: 'carbon:notification' },
      { name: 'message', cnName: '消息', icon: 'carbon:chat' },
      { name: 'email', cnName: '邮件', icon: 'carbon:email' },
      { name: 'phone', cnName: '电话', icon: 'carbon:phone' },
      { name: 'calendar', cnName: '日历', icon: 'carbon:calendar' },
      { name: 'time', cnName: '时间', icon: 'carbon:time' },
      { name: 'location', cnName: '位置', icon: 'carbon:location' },
      { name: 'logout', cnName: '退出', icon: 'carbon:logout' },
      { name: 'login', cnName: '登录', icon: 'carbon:login' },
      { name: 'password', cnName: '密码', icon: 'carbon:password' },
      { name: 'security', cnName: '安全', icon: 'carbon:security' },
      { name: 'key', cnName: '密钥', icon: 'carbon:key' },
      { name: 'database', cnName: '数据库', icon: 'carbon:data-base' },
      { name: 'api', cnName: 'API', icon: 'carbon:api' },
      { name: 'cloud', cnName: '云端', icon: 'carbon:cloud' },
      { name: 'server', cnName: '服务器', icon: 'carbon:bare-metal-server' },
      { name: 'network', cnName: '网络', icon: 'carbon:network-1' },
      { name: 'monitor', cnName: '监控', icon: 'carbon:activity' },
      { name: 'report', cnName: '报告', icon: 'carbon:report' },
      { name: 'analytics', cnName: '分析', icon: 'carbon:analytics' },
      { name: 'chart', cnName: '图表', icon: 'carbon:chart-line' },
      { name: 'money', cnName: '金钱', icon: 'carbon:money' },
      { name: 'shopping', cnName: '购物', icon: 'carbon:shopping-cart' },
      { name: 'order', cnName: '订单', icon: 'carbon:receipt' },
      { name: 'product', cnName: '产品', icon: 'carbon:product' },
      { name: 'category', cnName: '分类', icon: 'carbon:category' },
      { name: 'inventory', cnName: '库存', icon: 'carbon:inventory-management' },
      { name: 'warehouse', cnName: '仓库', icon: 'carbon:building' },
      { name: 'delivery', cnName: '配送', icon: 'carbon:delivery' },
      { name: 'truck', cnName: '货车', icon: 'carbon:delivery-truck' }
    ]
  },
  file: {
    name: '文件',
    color: '#2080f0',
    icons: [
      { name: 'folder', cnName: '文件夹', icon: 'carbon:folder' },
      { name: 'document', cnName: '文档', icon: 'carbon:document' },
      { name: 'image', cnName: '图片', icon: 'carbon:image' },
      { name: 'video', cnName: '视频', icon: 'carbon:video' },
      { name: 'music', cnName: '音乐', icon: 'carbon:music' },
      { name: 'download', cnName: '下载', icon: 'carbon:download' },
      { name: 'upload', cnName: '上传', icon: 'carbon:upload' },
      { name: 'copy', cnName: '复制', icon: 'carbon:copy' },
      { name: 'paste', cnName: '粘贴', icon: 'carbon:paste' },
      { name: 'cut', cnName: '剪切', icon: 'carbon:cut' },
      { name: 'export', cnName: '导出', icon: 'carbon:export' },
      { name: 'import', cnName: '导入', icon: 'carbon:document-import' },
      { name: 'print', cnName: '打印', icon: 'carbon:printer' },
      { name: 'archive', cnName: '归档', icon: 'carbon:archive' },
      { name: 'backup', cnName: '备份', icon: 'carbon:data-backup' },
      { name: 'link', cnName: '链接', icon: 'carbon:link' },
      { name: 'attachment', cnName: '附件', icon: 'carbon:attachment' },
      { name: 'code', cnName: '代码', icon: 'carbon:code' }
    ]
  },
  action: {
    name: '操作',
    color: '#f0a020',
    icons: [
      { name: 'undo', cnName: '撤销', icon: 'carbon:undo' },
      { name: 'redo', cnName: '重做', icon: 'carbon:redo' },
      { name: 'share', cnName: '分享', icon: 'carbon:share' },
      { name: 'loading', cnName: '加载中', icon: 'carbon:circle-dash' },
      { name: 'checkmark', cnName: '勾选', icon: 'carbon:checkmark' },
      { name: 'filter', cnName: '筛选', icon: 'carbon:filter' },
      { name: 'sort', cnName: '排序', icon: 'carbon:sort-ascending' },
      { name: 'menu', cnName: '菜单', icon: 'carbon:menu' },
      { name: 'overflow', cnName: '更多', icon: 'carbon:overflow-menu-horizontal' },
      { name: 'sync', cnName: '同步', icon: 'mdi:sync' },
      { name: 'reset', cnName: '重置', icon: 'carbon:reset' },
      { name: 'restart', cnName: '重启', icon: 'carbon:restart' },
      { name: 'power', cnName: '电源', icon: 'carbon:power' },
      { name: 'play', cnName: '播放', icon: 'carbon:play' },
      { name: 'pause', cnName: '暂停', icon: 'carbon:pause' },
      { name: 'stop', cnName: '停止', icon: 'carbon:stop' },
      { name: 'maximize', cnName: '最大化', icon: 'carbon:maximize' },
      { name: 'minimize', cnName: '最小化', icon: 'carbon:minimize' }
    ]
  },
  status: {
    name: '状态',
    color: '#d03050',
    icons: [
      { name: 'warning', cnName: '警告', icon: 'carbon:warning' },
      { name: 'error', cnName: '错误', icon: 'carbon:error' },
      { name: 'info', cnName: '信息', icon: 'carbon:information' },
      { name: 'help', cnName: '帮助', icon: 'carbon:help' },
      { name: 'view', cnName: '查看', icon: 'carbon:view' },
      { name: 'view-off', cnName: '隐藏', icon: 'carbon:view-off' },
      { name: 'locked', cnName: '锁定', icon: 'carbon:locked' },
      { name: 'unlocked', cnName: '解锁', icon: 'carbon:unlocked' },
      { name: 'success', cnName: '成功', icon: 'carbon:checkmark-filled' },
      { name: 'pending', cnName: '等待', icon: 'carbon:pending' },
      { name: 'in-progress', cnName: '进行中', icon: 'carbon:in-progress' },
      { name: 'complete', cnName: '完成', icon: 'carbon:checkmark-outline' }
    ]
  },
  social: {
    name: '社交',
    color: '#9c27b0',
    icons: [
      { name: 'favorite', cnName: '喜欢', icon: 'carbon:favorite' },
      { name: 'star', cnName: '星标', icon: 'carbon:star' },
      { name: 'star-filled', cnName: '已标星', icon: 'carbon:star-filled' },
      { name: 'thumbs-up', cnName: '点赞', icon: 'carbon:thumbs-up' },
      { name: 'thumbs-down', cnName: '踩', icon: 'carbon:thumbs-down' },
      { name: 'bookmark', cnName: '书签', icon: 'carbon:bookmark' },
      { name: 'bookmark-filled', cnName: '已收藏', icon: 'carbon:bookmark-filled' },
      { name: 'flag', cnName: '标记', icon: 'carbon:flag' },
      { name: 'pin', cnName: '固定', icon: 'carbon:pin' },
      { name: 'tag', cnName: '标签', icon: 'carbon:tag' }
    ]
  },
  arrow: {
    name: '箭头',
    color: '#0ea5e9',
    icons: [
      { name: 'arrow-up', cnName: '向上', icon: 'carbon:arrow-up' },
      { name: 'arrow-down', cnName: '向下', icon: 'carbon:arrow-down' },
      { name: 'arrow-left', cnName: '向左', icon: 'carbon:arrow-left' },
      { name: 'arrow-right', cnName: '向右', icon: 'carbon:arrow-right' },
      { name: 'chevron-up', cnName: '上箭头', icon: 'carbon:chevron-up' },
      { name: 'chevron-down', cnName: '下箭头', icon: 'carbon:chevron-down' },
      { name: 'chevron-left', cnName: '左箭头', icon: 'carbon:chevron-left' },
      { name: 'chevron-right', cnName: '右箭头', icon: 'carbon:chevron-right' }
    ]
  },
  data: {
    name: '数据',
    color: '#10b981',
    icons: [
      { name: 'calendar', cnName: '日历', icon: 'carbon:calendar' },
      { name: 'time', cnName: '时间', icon: 'carbon:time' },
      { name: 'location', cnName: '位置', icon: 'carbon:location' },
      { name: 'task', cnName: '任务', icon: 'carbon:task' },
      { name: 'chart-line', cnName: '折线图', icon: 'carbon:chart-line' },
      { name: 'chart-bar', cnName: '柱状图', icon: 'carbon:chart-bar' },
      { name: 'chart-pie', cnName: '饼图', icon: 'carbon:chart-pie' },
      { name: 'chart-area', cnName: '面积图', icon: 'carbon:chart-area' },
      { name: 'dashboard', cnName: '仪表盘', icon: 'carbon:dashboard' },
      { name: 'data-table', cnName: '数据表', icon: 'carbon:data-table' },
      { name: 'data-view', cnName: '数据视图', icon: 'carbon:data-view' },
      { name: 'data-vis', cnName: '数据可视化', icon: 'carbon:data-vis-1' },
      { name: 'statistics', cnName: '统计', icon: 'carbon:chart-bar' },
      { name: 'trend-up', cnName: '上升趋势', icon: 'carbon:arrow-up' },
      { name: 'trend-down', cnName: '下降趋势', icon: 'carbon:arrow-down' }
    ]
  },
  business: {
    name: '业务',
    color: '#8b5cf6',
    icons: [
      { name: 'customer', cnName: '客户', icon: 'carbon:user-multiple' },
      { name: 'team', cnName: '团队', icon: 'carbon:group' },
      { name: 'organization', cnName: '组织', icon: 'carbon:enterprise' },
      { name: 'department', cnName: '部门', icon: 'carbon:building' },
      { name: 'role', cnName: '角色', icon: 'carbon:user-role' },
      { name: 'permission', cnName: '权限', icon: 'carbon:security' },
      { name: 'workflow', cnName: '工作流', icon: 'carbon:flow' },
      { name: 'process', cnName: '流程', icon: 'carbon:process-automate' },
      { name: 'approval', cnName: '审批', icon: 'carbon:checkmark-filled' },
      { name: 'contract', cnName: '合同', icon: 'carbon:document-signed' },
      { name: 'invoice', cnName: '发票', icon: 'carbon:receipt' },
      { name: 'payment', cnName: '支付', icon: 'carbon:money' },
      { name: 'finance', cnName: '财务', icon: 'carbon:money' },
      { name: 'budget', cnName: '预算', icon: 'carbon:piggy-bank' },
      { name: 'project', cnName: '项目', icon: 'carbon:folder' },
      { name: 'milestone', cnName: '里程碑', icon: 'carbon:milestone' }
    ]
  },
  system: {
    name: '系统',
    color: '#ef4444',
    icons: [
      { name: 'config', cnName: '配置', icon: 'carbon:settings-adjust' },
      { name: 'log', cnName: '日志', icon: 'carbon:document-tasks' },
      { name: 'audit', cnName: '审计', icon: 'carbon:document-tasks' },
      { name: 'backup', cnName: '备份', icon: 'carbon:data-backup' },
      { name: 'restore', cnName: '恢复', icon: 'carbon:restart' },
      { name: 'maintenance', cnName: '维护', icon: 'carbon:tools' },
      { name: 'update', cnName: '更新', icon: 'carbon:upgrade' },
      { name: 'version', cnName: '版本', icon: 'carbon:version' },
      { name: 'plugin', cnName: '插件', icon: 'carbon:plug' },
      { name: 'extension', cnName: '扩展', icon: 'carbon:plug' },
      { name: 'integration', cnName: '集成', icon: 'carbon:connect' },
      { name: 'webhook', cnName: 'Webhook', icon: 'carbon:webhook' },
      { name: 'schedule', cnName: '调度', icon: 'carbon:timer' },
      { name: 'cron', cnName: '定时任务', icon: 'carbon:alarm' },
      { name: 'queue', cnName: '队列', icon: 'carbon:list' },
      { name: 'cache', cnName: '缓存', icon: 'carbon:data-enrichment' }
    ]
  },
  software: {
    name: '软件',
    color: '#06b6d4',
    icons: [
      { name: 'chrome', cnName: 'Chrome', icon: 'mdi:google-chrome' },
      { name: 'firefox', cnName: 'Firefox', icon: 'mdi:firefox' },
      { name: 'edge', cnName: 'Edge', icon: 'mdi:microsoft-edge' },
      { name: 'safari', cnName: 'Safari', icon: 'mdi:apple-safari' },
      { name: 'vscode', cnName: 'VS Code', icon: 'mdi:microsoft-visual-studio-code' },
      { name: 'github', cnName: 'GitHub', icon: 'mdi:github' },
      { name: 'gitlab', cnName: 'GitLab', icon: 'mdi:gitlab' },
      { name: 'git', cnName: 'Git', icon: 'mdi:git' },
      { name: 'docker', cnName: 'Docker', icon: 'mdi:docker' },
      { name: 'kubernetes', cnName: 'Kubernetes', icon: 'mdi:kubernetes' },
      { name: 'nodejs', cnName: 'Node.js', icon: 'mdi:nodejs' },
      { name: 'npm', cnName: 'NPM', icon: 'mdi:npm' },
      { name: 'yarn', cnName: 'Yarn', icon: 'mdi:package-variant' },
      { name: 'vue', cnName: 'Vue.js', icon: 'mdi:vuejs' },
      { name: 'react', cnName: 'React', icon: 'mdi:react' },
      { name: 'angular', cnName: 'Angular', icon: 'mdi:angular' },
      { name: 'javascript', cnName: 'JavaScript', icon: 'mdi:language-javascript' },
      { name: 'typescript', cnName: 'TypeScript', icon: 'mdi:language-typescript' },
      { name: 'python', cnName: 'Python', icon: 'mdi:language-python' },
      { name: 'java', cnName: 'Java', icon: 'mdi:language-java' },
      { name: 'csharp', cnName: 'C#', icon: 'mdi:language-csharp' },
      { name: 'php', cnName: 'PHP', icon: 'mdi:language-php' },
      { name: 'mysql', cnName: 'MySQL', icon: 'mdi:database' },
      { name: 'postgresql', cnName: 'PostgreSQL', icon: 'mdi:elephant' },
      { name: 'mongodb', cnName: 'MongoDB', icon: 'mdi:leaf' },
      { name: 'redis', cnName: 'Redis', icon: 'mdi:database-outline' },
      { name: 'nginx', cnName: 'Nginx', icon: 'mdi:server-network' },
      { name: 'apache', cnName: 'Apache', icon: 'mdi:server' },
      { name: 'linux', cnName: 'Linux', icon: 'mdi:linux' },
      { name: 'windows', cnName: 'Windows', icon: 'mdi:microsoft-windows' },
      { name: 'apple', cnName: 'macOS', icon: 'mdi:apple' },
      { name: 'android', cnName: 'Android', icon: 'mdi:android' },
      { name: 'ios', cnName: 'iOS', icon: 'mdi:apple-ios' },
      { name: 'slack', cnName: 'Slack', icon: 'mdi:slack' },
      { name: 'discord', cnName: 'Discord', icon: 'mdi:discord' },
      { name: 'teams', cnName: 'Teams', icon: 'mdi:microsoft-teams' },
      { name: 'zoom', cnName: 'Zoom', icon: 'mdi:video' },
      { name: 'figma', cnName: 'Figma', icon: 'mdi:vector-square' },
      { name: 'sketch', cnName: 'Sketch', icon: 'mdi:pencil-ruler' },
      { name: 'photoshop', cnName: 'Photoshop', icon: 'mdi:image-edit' },
      { name: 'illustrator', cnName: 'Illustrator', icon: 'mdi:vector-triangle' },
      { name: 'office', cnName: 'Office', icon: 'mdi:microsoft-office' },
      { name: 'word', cnName: 'Word', icon: 'mdi:microsoft-word' },
      { name: 'excel', cnName: 'Excel', icon: 'mdi:microsoft-excel' },
      { name: 'powerpoint', cnName: 'PowerPoint', icon: 'mdi:microsoft-powerpoint' },
      { name: 'notion', cnName: 'Notion', icon: 'mdi:notebook-outline' },
      { name: 'trello', cnName: 'Trello', icon: 'mdi:trello' },
      { name: 'jira', cnName: 'Jira', icon: 'mdi:jira' },
      { name: 'confluence', cnName: 'Confluence', icon: 'mdi:book-open-page-variant' },
      { name: 'wechat', cnName: '微信', icon: 'mdi:wechat' },
      { name: 'qq', cnName: 'QQ', icon: 'mdi:qqchat' },
      { name: 'alipay', cnName: '支付宝', icon: 'mdi:wallet' }
    ]
  }
};

export const ALL_ICON_ITEMS: readonly FlattenedIconEntry[] = Object.freeze(
  Object.entries(ICON_CATEGORIES).flatMap(([category, group]) =>
    group.icons.map(icon => ({
      ...icon,
      category,
      categoryName: group.name,
      categoryColor: group.color
    }))
  )
);
