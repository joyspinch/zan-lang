const local: App.I18n.Schema = {
  system: {
    title: 'Zan AdminUI',
    updateTitle: '系统版本更新通知',
    updateContent: '检测到系统有新版本发布，是否立即刷新页面？',
    updateConfirm: '立即刷新',
    updateCancel: '稍后再说'
  },
  common: {
    action: '操作',
    add: '新增',
    addSuccess: '添加成功',
    backToHome: '返回首页',
    batchDelete: '批量删除',
    cancel: '取消',
    close: '关闭',
    check: '勾选',
    expandColumn: '展开列',
    columnSetting: '列设置',
    config: '配置',
    confirm: '确认',
    delete: '删除',
    deleteSuccess: '删除成功',
    confirmDelete: '确认删除吗？',
    edit: '编辑',
    warning: '警告',
    error: '错误',
    index: '序号',
    keywordSearch: '请输入关键词搜索',
    logout: '退出登录',
    logoutConfirm: '确认退出登录吗？',
    lookForward: '敬请期待',
    modify: '修改',
    modifySuccess: '修改成功',
    noData: '无数据',
    operate: '操作',
    pleaseCheckValue: '请检查输入的值是否合法',
    refresh: '刷新',
    reset: '重置',
    search: '搜索',
    switch: '切换',
    tip: '提示',
    trigger: '触发',
    update: '更新',
    updateSuccess: '更新成功',
    userCenter: '个人中心',
    yesOrNo: {
      yes: '是',
      no: '否'
    }
  },
  request: {
    logout: '请求失败后登出用户',
    logoutMsg: '用户状态失效，请重新登录',
    logoutWithModal: '请求失败后弹出模态框再登出用户',
    logoutWithModalMsg: '用户状态失效，请重新登录',
    tokenExpired: '登录凭证已过期'
  },
  theme: {
    themeDrawerTitle: '工作台外观配置',
    tabs: {
      appearance: '外观',
      layout: '布局',
      general: '通用',
      preset: '皮肤'
    },
    appearance: {
      themeSchema: {
        title: '主题模式',
        light: '亮色模式',
        dark: '暗黑模式',
        auto: '跟随系统'
      },
      grayscale: '灰色模式',
      colourWeakness: '色弱模式',
      themeColor: {
        title: '主题颜色',
        primary: '主色',
        info: '信息色',
        success: '成功色',
        warning: '警告色',
        error: '错误色',
        followPrimary: '跟随主色'
      },
      themeRadius: {
        title: '组件圆角'
      },
      gridDensity: {
        title: '表格行距',
        auto: '跟随皮肤',
        compact: '紧凑',
        standard: '标准',
        comfortable: '宽松',
        hint: '手动选择后，换肤保留行距。页面指定的行高优先。'
      },
      preset: {
        title: 'Zan 皮肤预设',
        hint: '点选即可预览，保存后同步到账号。',
        custom: '自定义',
        porcelain: {
          name: '瓷白 Porcelain',
          desc: '瓷白配 Zan 蓝，适合日常办公'
        },
        graphite: {
          name: '石墨 Graphite',
          desc: '柔和深灰，适合长时间处理数据'
        },
        obsidian: {
          name: '黑曜 Obsidian',
          desc: '深黑配蓝紫，适合监控看板'
        },
        linen: {
          name: '亚麻 Linen',
          desc: '暖纸色，适合阅读与审批'
        },
        luxe: {
          name: '黑金 Luxe',
          desc: '深棕配金色，突出经营指标'
        },
        compact: {
          name: '高密工作台 Compact',
          desc: '紧凑行距，一屏查看更多记录'
        }
      }
    },
    layout: {
      layoutMode: {
        title: '导航布局',
        vertical: '侧栏导航模式',
        horizontal: '顶栏导航模式',
        vertical_detail: '标准 Zan 工作台侧栏导航布局，左侧模块树，右侧主数据区。',
        horizontal_detail: '顶部水平导航布局，最大化横向内容视野。'
      },
      tab: {
        title: '标签栏设置',
        visible: '显示标签栏',
        cache: '刷新后恢复标签',
        cacheTip: '重新加载浏览器页面时恢复已打开的标签、固定状态和网址中的查询条件。未提交的草稿不会保存。',
        height: '标签栏高度',
        mode: {
          title: '标签栏风格',
          slider: '下划线风格',
          button: '卡片按钮风格'
        },
        closeByMiddleClick: '鼠标中键关闭标签页',
        closeByMiddleClickTip: '启用后可以使用鼠标中键点击标签页进行关闭'
      },
      header: {
        title: '顶栏设置',
        height: '顶栏高度',
        breadcrumb: {
          visible: '显示面包屑',
          showIcon: '显示面包屑图标'
        }
      },
      sider: {
        title: '侧边栏设置',
        inverted: '深色侧边栏',
        width: '侧边栏宽度',
        collapsedWidth: '侧边栏折叠宽度'
      },
      footer: {
        title: '底栏设置',
        visible: '显示底栏',
        fixed: '固定底栏',
        height: '底栏高度',
        right: '底栏居右'
      },
      content: {
        title: '内容区域设置',
        scrollMode: {
          title: '滚动模式',
          tip: '主体滚动仅内容区独立滚动，外层滚动可携带顶栏底栏一起滚动',
          wrapper: '外层滚动',
          content: '主体滚动'
        },
        page: {
          animate: '页面切换动画',
          mode: {
            title: '页面切换动画类型',
            'fade-slide': '滑动',
            fade: '淡入淡出',
            'fade-bottom': '底部消退',
            'fade-scale': '缩放消退',
            'zoom-fade': '渐变',
            'zoom-out': '闪现',
            none: '无'
          }
        },
        fixedHeaderAndTab: '固定顶栏和标签栏'
      }
    },
    general: {
      title: '通用设置',
      watermark: {
        title: '水印设置',
        visible: '显示全屏水印',
        text: '自定义水印文本',
        enableUserName: '启用用户名水印',
        enableTime: '显示当前时间',
        timeFormat: '时间格式'
      },
      multilingual: {
        title: '多语言设置',
        visible: '显示多语言按钮'
      },
      globalSearch: {
        title: '全局搜索设置',
        visible: '显示全局搜索按钮'
      }
    },
    configOperation: {
      saveConfig: '保存配置',
      saveSuccessMsg: '配置保存成功',
      undo: '撤销更改',
      localOnly: '已保留本机设置，账号同步失败，请重试。',
      saveErrorMsg: '配置保存失败',
      resetConfig: '重置配置'
    }
  },
  route: {
    login: '登录',
    403: '无权限',
    404: '页面不存在',
    500: '服务器错误',
    home: '首页',
    vlist: '列表页'
  },
  page: {
    login: {
      common: {
        userNameLabel: '账号',
        passwordLabel: '密码',
        userNamePlaceholder: '请输入用户名',
        phonePlaceholder: '请输入手机号',
        codePlaceholder: '请输入验证码',
        passwordPlaceholder: '请输入密码',
        confirmPasswordPlaceholder: '请再次输入密码',
        confirm: '确定',
        back: '返回',
        validateSuccess: '验证成功',
        loginSuccess: '登录成功',
        welcomeBack: '欢迎回来，{userName} ！'
      },
      pwdLogin: {
        title: '账号密码登录',
        rememberMe: '记住我',
        forgetPassword: '忘记密码？'
      },
      codeLogin: {
        getCode: '获取验证码',
        sendCodeSuccess: '验证码发送成功'
      },
      resetPwd: {
        title: '重置密码',
        email: '绑定邮箱',
        code: '邮箱验证码',
        password: '新密码',
        back: '返回登录',
        success: '密码已重置，请重新登录',
        invalid: '请填写有效邮箱、六位验证码和新密码'
      }
    }
  },
  form: {
    required: '不能为空',
    userName: {
      required: '请输入用户名',
      invalid: '用户名格式不正确'
    },
    phone: {
      required: '请输入手机号',
      invalid: '手机号格式不正确'
    },
    pwd: {
      required: '请输入密码',
      invalid: '密码格式不正确，6-18位字符，包含字母、数字、下划线'
    },
    confirmPwd: {
      required: '请输入确认密码',
      invalid: '两次输入密码不一致'
    },
    code: {
      required: '请输入验证码',
      invalid: '验证码格式不正确'
    },
    email: {
      required: '请输入邮箱',
      invalid: '邮箱格式不正确'
    }
  },
  dropdown: {
    closeCurrent: '关闭',
    closeOther: '关闭其它',
    closeLeft: '关闭左侧',
    closeRight: '关闭右侧',
    closeAll: '关闭所有',
    pin: '固定标签',
    unpin: '取消固定'
  },
  icon: {
    themeConfig: '外观配置',
    themeSchema: '主题模式',
    lang: '切换语言',
    fullscreen: '全屏',
    fullscreenExit: '退出全屏',
    reload: '刷新页面',
    collapse: '折叠菜单',
    expand: '展开菜单',
    pin: '固定',
    unpin: '取消固定'
  },
  datatable: {
    itemCount: '共 {total} 条'
  }
};

export default local;
