const local: App.I18n.Schema = {
  system: {
    title: 'Zan AdminUI',
    updateTitle: 'System Version Update Notification',
    updateContent: 'A new version of the system has been detected. Do you want to refresh the page immediately?',
    updateConfirm: 'Refresh immediately',
    updateCancel: 'Later'
  },
  common: {
    action: 'Action',
    add: 'Add',
    addSuccess: 'Add Success',
    backToHome: 'Back to home',
    batchDelete: 'Batch Delete',
    cancel: 'Cancel',
    close: 'Close',
    check: 'Check',
    expandColumn: 'Expand Column',
    columnSetting: 'Column Setting',
    config: 'Config',
    confirm: 'Confirm',
    delete: 'Delete',
    deleteSuccess: 'Delete Success',
    confirmDelete: 'Are you sure you want to delete?',
    edit: 'Edit',
    warning: 'Warning',
    error: 'Error',
    index: 'Index',
    keywordSearch: 'Please enter keyword',
    logout: 'Logout',
    logoutConfirm: 'Are you sure you want to log out?',
    lookForward: 'Coming soon',
    modify: 'Modify',
    modifySuccess: 'Modify Success',
    noData: 'No Data',
    operate: 'Operate',
    pleaseCheckValue: 'Please check whether the value is valid',
    refresh: 'Refresh',
    reset: 'Reset',
    search: 'Search',
    switch: 'Switch',
    tip: 'Tip',
    trigger: 'Trigger',
    update: 'Update',
    updateSuccess: 'Update Success',
    userCenter: 'User Center',
    yesOrNo: {
      yes: 'Yes',
      no: 'No'
    }
  },
  request: {
    logout: 'Logout user after request failed',
    logoutMsg: 'User status is invalid, please log in again',
    logoutWithModal: 'Pop up modal after request failed and then log out user',
    logoutWithModalMsg: 'User status is invalid, please log in again',
    tokenExpired: 'Session token has expired'
  },
  theme: {
    themeDrawerTitle: 'Workbench Appearance',
    tabs: {
      appearance: 'Appearance',
      layout: 'Layout',
      general: 'General',
      preset: 'Skins'
    },
    appearance: {
      themeSchema: {
        title: 'Theme Schema',
        light: 'Light',
        dark: 'Dark',
        auto: 'Follow System'
      },
      grayscale: 'Grayscale',
      colourWeakness: 'Colour Weakness',
      themeColor: {
        title: 'Theme Color',
        primary: 'Primary',
        info: 'Info',
        success: 'Success',
        warning: 'Warning',
        error: 'Error',
        followPrimary: 'Follow Primary'
      },
      themeRadius: {
        title: 'Border Radius'
      },
      gridDensity: {
        title: 'Table density',
        auto: 'Auto',
        compact: 'Compact',
        standard: 'Standard',
        comfortable: 'Roomy',
        hint: 'Your choice applies across skins. Page-specific row heights take priority.'
      },
      preset: {
        title: 'Zan Skin Presets',
        hint: 'Select to preview. Save to sync with your account.',
        custom: 'Custom',
        porcelain: {
          name: 'Porcelain',
          desc: 'Crisp porcelain canvas with cobalt accent, aligned with Zan.Gui default'
        },
        graphite: {
          name: 'Graphite',
          desc: 'Calm neutral graphite dark workbench for extended operational sessions'
        },
        obsidian: {
          name: 'Obsidian',
          desc: 'Deep obsidian dark canvas with crisp contrast for monitoring & IoT'
        },
        linen: {
          name: 'Linen',
          desc: 'Warm archival linen parchment with umber accent for long-form reading'
        },
        luxe: {
          name: 'Luxe',
          desc: 'Refined ebony canvas with restrained brushed-gold accents'
        },
        compact: {
          name: 'Compact Workbench',
          desc: 'Slim chrome maximizing viewport density for wide data tables'
        }
      }
    },
    layout: {
      layoutMode: {
        title: 'Navigation Layout',
        vertical: 'Sidebar Navigation',
        horizontal: 'Topbar Navigation',
        vertical_detail: 'Canonical Zan sidebar workbench layout with module tree on the left and workspace on the right.',
        horizontal_detail: 'Top horizontal navigation maximizing full-width viewport space.'
      },
      tab: {
        title: 'Tab Settings',
        visible: 'Tab Visible',
        cache: 'Restore tabs on reload',
        cacheTip: 'Restore open tabs, pins and URL filters when the browser reloads. Unsaved drafts are lost.',
        height: 'Tab Height',
        mode: {
          title: 'Tab Style',
          slider: 'Underline',
          button: 'Card Button'
        },
        closeByMiddleClick: 'Close Tab by Middle Click',
        closeByMiddleClickTip: 'Enable closing tabs by clicking with the middle mouse button'
      },
      header: {
        title: 'Header Settings',
        height: 'Header Height',
        breadcrumb: {
          visible: 'Breadcrumb Visible',
          showIcon: 'Breadcrumb Icon Visible'
        }
      },
      sider: {
        title: 'Sidebar Settings',
        inverted: 'Dark Sidebar',
        width: 'Sidebar Width',
        collapsedWidth: 'Collapsed Width'
      },
      footer: {
        title: 'Footer Settings',
        visible: 'Footer Visible',
        fixed: 'Fixed Footer',
        height: 'Footer Height',
        right: 'Right Footer'
      },
      content: {
        title: 'Content Area Settings',
        scrollMode: {
          title: 'Scroll Mode',
          tip: 'Content scroll isolates main viewport scrolling; wrapper scroll moves header and footer together',
          wrapper: 'Wrapper',
          content: 'Content'
        },
        page: {
          animate: 'Page Transition',
          mode: {
            title: 'Transition Style',
            fade: 'Fade',
            'fade-slide': 'Slide',
            'fade-bottom': 'Fade Bottom',
            'fade-scale': 'Fade Scale',
            'zoom-fade': 'Zoom Fade',
            'zoom-out': 'Zoom Out',
            none: 'None'
          }
        },
        fixedHeaderAndTab: 'Fixed Header And Tab'
      }
    },
    general: {
      title: 'General Settings',
      watermark: {
        title: 'Watermark Settings',
        visible: 'Full-Screen Watermark',
        text: 'Custom Watermark Text',
        enableUserName: 'Enable Username Watermark',
        enableTime: 'Show Current Time',
        timeFormat: 'Time Format'
      },
      multilingual: {
        title: 'Language Switcher',
        visible: 'Display language button'
      },
      globalSearch: {
        title: 'Global Search',
        visible: 'Display global search button'
      }
    },
    configOperation: {
      saveConfig: 'Save Config',
      saveSuccessMsg: 'Config saved successfully',
      undo: 'Undo changes',
      localOnly: 'Saved locally. Account sync failed. Please retry.',
      saveErrorMsg: 'Failed to save config',
      resetConfig: 'Reset Config'
    }
  },
  route: {
    login: 'Sign In',
    403: 'Access Restricted',
    404: 'Page Not Found',
    500: 'Service Unavailable',
    home: 'Home',
    vlist: 'List'
  },
  page: {
    login: {
      common: {
        userNameLabel: 'Account',
        passwordLabel: 'Password',
        userNamePlaceholder: 'Enter account name',
        phonePlaceholder: 'Enter phone number',
        codePlaceholder: 'Enter verification code',
        passwordPlaceholder: 'Enter password',
        confirmPasswordPlaceholder: 'Confirm password',
        confirm: 'Confirm',
        back: 'Back',
        validateSuccess: 'Verified',
        loginSuccess: 'Signed in',
        welcomeBack: 'Welcome back, {userName}!'
      },
      pwdLogin: {
        title: 'Account Sign In',
        rememberMe: 'Remember me',
        forgetPassword: 'Forgot password?'
      },
      codeLogin: {
        getCode: 'Send code',
        sendCodeSuccess: 'Verification code sent'
      },
      resetPwd: {
        title: 'Reset Password',
        email: 'Account email',
        code: 'Email code',
        password: 'New password',
        back: 'Back to sign in',
        success: 'Password reset. Please sign in again.',
        invalid: 'Enter a valid email, six-digit code and new password.'
      }
    }
  },
  form: {
    required: 'Cannot be empty',
    userName: {
      required: 'Please enter account name',
      invalid: 'Account format is invalid'
    },
    phone: {
      required: 'Please enter phone number',
      invalid: 'Phone number format is invalid'
    },
    pwd: {
      required: 'Please enter password',
      invalid: '6-18 characters, letters, digits, or underscores'
    },
    confirmPwd: {
      required: 'Please confirm password',
      invalid: 'Passwords do not match'
    },
    code: {
      required: 'Please enter verification code',
      invalid: 'Verification code format is invalid'
    },
    email: {
      required: 'Please enter email',
      invalid: 'Email format is invalid'
    }
  },
  dropdown: {
    closeCurrent: 'Close Current',
    closeOther: 'Close Other',
    closeLeft: 'Close Left',
    closeRight: 'Close Right',
    closeAll: 'Close All',
    pin: 'Pin Tab',
    unpin: 'Unpin Tab'
  },
  icon: {
    themeConfig: 'Appearance',
    themeSchema: 'Color Mode',
    lang: 'Switch Language',
    fullscreen: 'Fullscreen',
    fullscreenExit: 'Exit Fullscreen',
    reload: 'Reload Page',
    collapse: 'Collapse Menu',
    expand: 'Expand Menu',
    pin: 'Pin',
    unpin: 'Unpin'
  },
  datatable: {
    itemCount: 'Total {total} items'
  }
};

export default local;
