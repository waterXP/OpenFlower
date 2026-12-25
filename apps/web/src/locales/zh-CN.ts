import { DEFAULT_SITE_NAME } from '@openflower/ui/home'
export default {
  common: {
    add: '添加',
    addSuccess: '添加成功',
    edit: '编辑',
    editSuccess: '编辑成功',
    delete: '删除',
    deleteSuccess: '删除成功',
    // save: '保存',
    update: '修改',
    saveSuccess: '保存成功',
    updateUserSuccess: '修改用户信息成功',
    reset: '重置',
    action: '操作',
    export: '导出',
    exportSuccess: '导出成功',
    import: '导入',
    importSuccess: '导入成功',
    clear: '清空',
    clearSuccess: '清空成功',
    yes: '是',
    no: '否',
    confirm: '确定',
    cancel: '取消',
    download: '下载',
    noData: '暂无数据',
    wrong: '好像出错了，请稍后再试。',
    success: '操作成功',
    failed: '操作失败',
    verify: '验证',
    unauthorizedTips: '未经授权，请先进行验证。',
    stopResponding: '停止响应',
  },
  chat: {
    newChatButton: '新建聊天',
    placeholder: '来说点什么吧...（Shift + Enter = 换行）',
    placeholderMobile: '来说点什么...',
    copy: '复制',
    copied: '复制成功',
    copyCode: '复制代码',
    clearChat: '清空会话',
    clearChatConfirm: '是否清空会话?',
    exportImage: '保存会话到图片',
    exportImageConfirm: '是否将会话保存为图片?',
    exportSuccess: '保存成功',
    exportFailed: '保存失败',
    usingContext: '上下文模式',
    turnOnContext: '当前模式下, 发送消息会携带之前的聊天记录',
    turnOffContext: '当前模式下, 发送消息不会携带之前的聊天记录',
    deleteMessage: '删除消息',
    deleteMessageConfirm: '是否删除此消息?',
    deleteHistoryConfirm: '确定删除此记录?',
    clearHistoryConfirm: '确定清空聊天记录?',
    preview: '预览',
    showRawText: '显示原文',
    //placeholder: '来说点什么吧...（Shift + Enter = 换行，"/" 触发提示词）'
  },
  setting: {
    setting: '设置',
    general: '总览',
    advanced: '高级',
    // config: '配置',
    personalInfo: '个人信息',
    avatarLink: '头像链接',
    // name: '名称',
    name: '用户名称',
    sign: '用户签名',
    role: '角色设定',
    resetUserInfo: '重置用户信息',
    chatHistory: '聊天记录',
    theme: '主题',
    language: '语言',
    api: 'API',
    reverseProxy: '反向代理',
    timeout: '超时',
    socks: 'Socks',
    httpsProxy: 'HTTPS Proxy',
    balance: 'API余额',
    config: '配置',
    description: '描述',
    temperature: 'Temperature',
    top_p: 'Top_p',
    monthlyUsage: '本月使用量',
  },
  store: {
    siderButton: '提示词商店',
    local: '本地',
    online: '在线',
    title: '标题',
    description: '描述',
    clearStoreConfirm: '是否清空数据？',
    importPlaceholder: '请粘贴 JSON 数据到此处',
    addRepeatTitleTips: '标题重复，请重新输入',
    addRepeatContentTips: '内容重复：{msg}，请重新输入',
    editRepeatTitleTips: '标题冲突，请重新修改',
    editRepeatContentTips: '内容冲突{msg} ，请重新修改',
    importError: '键值不匹配',
    importRepeatTitle: '标题重复跳过：{msg}',
    importRepeatContent: '内容重复跳过：{msg}',
    onlineImportWarning: '注意：请检查 JSON 文件来源！',
    downloadError: '请检查网络状态与 JSON 文件有效性',
  },


  mjset: {
    server: '服务端'
    , about: '关于'
    , model: '模型'
    , sysname: 'AI绘图'
  }

  , mjtab: {
    chat: '对话'
    , draw: '绘画'
    , drawinfo: 'AI绘画 Midjourney引擎'
    , gallery: '画廊'
    , galleryInfo: '我的画廊'
  }
  , mjchat: {
    loading: '正在载入图片'
    , openurl: '直接打开链接'
    , failReason: '失败原因：'
    , reload: '重新获取'
    , progress: '进度：'
    , wait: '任务已经提交请等待...'
    , reroll: '重绘'
    , wait2: '任务 {id} 已经提交请等待'
    , redrawEditing: '局部重绘编辑'
    , face: '换脸'
    , blend: '混图'
    , draw: '文生图'
    , imgToText: '图生文'
    , submiting: '提交中'
    , submit: '提交'
    , wait3: '请勿关闭! 图片生成中...'
    , success: '保存成功'
    , successTitle: '成功'
    , modlePlaceholder: '自定义模型多个用空格隔开，不是必须'
    , myModle: '自定义模型'
    , historyCnt: '上下文数量'
    , historyToken: '更多的上下文会使记忆更精确，但会消耗更多的额度'
    , historyTCnt: '回复数'
    , historyTCntInfo: '(max_tokens)回复数越大 ,越有可能消耗更多的额度'
    , role: '角色设定'
    , rolePlaceholder: '给你的会话设置一个专属的角色，不是必须'
    , loading2: '正在加载...'
    , loadmore: '加载更多'
    , nofind: '未能找到'
    , nofind2: '相关内容, 你可尝试以下内容'
    , success2: '切换成功！'
    , modelChange: '模型切换'
    , search: '搜索'
    , searchPlaceholder: 'GPTs名字、介绍'
    , attr: '附件'
    , noproduct: '画廊还没有您的作品'
    , myGallery: '我的画廊'
    , yourHead: '你的照片'
    , your2Head: '换脸的照片'
    , tipInfo: '使用说明：<li>请注意图片都须包含人脸、否则可能出图异常 </li> <li>你的头像：建议用一寸个人照效果更佳</li> <li>明星图：也可以通过mj绘制出来之后使用</li> <li>单张图片大小不可大于5M</li>'
    , placeInput: '请填写提示词！'
    , more5sb: '最多上传5张图片'
    , exSuccess: '导出成功... 请看下载栏'
    , downloadSave: "ai绘画.txt"
    , noproducet: "暂时没成熟作品"
    , imgBili: '图片比例'
    , imagEx: '作品图片链接导出'
    , prompt: '提示词'
    , imgCYes: '含有垫图'
    , imgCUpload: '自传垫图'
    , imgCInfo: '垫图说明：<br/> 1.垫图可使用自己的图片作为基础，让MJ来绘图<br/> 2.可以使用多张垫图 最多5张， 单张图片不超过1M<br/>'
    , imgCadd: '+添加'
    , del: '删除'
    , img2text: '图生文'
    , img2textinfo: '不知如何写提示词？用图生文试试！<br/>提交图片，出提示词'
    , traning: '翻译中...'
    , imgcreate: '生成图片'
    , imginfo: '其他参数：  <li>1 --no 忽略 --no car 图中不出现车 </li><li>2 --seed 可先获取种子 --seed 123456 </li> <li>3 --chaos 10 混合(范围：0-100)</li> <li>4 --tile 碎片化 </li>  <li>5 --cw 0 只参考五官, 100 参考五官、头发、服装等  </li>'
    , tStyle: '风格'
    , tView: '视角'
    , tShot: '人物镜头'
    , tLight: '灯光'
    , tQuality: '画质'
    , tStyles: '艺术程度'
    , tVersion: '模型版本'
    , dalleInfo: ' 使用说明：   <li> 图像解析根据您上传的图片，解读出相关的提示词 </li>  <li>提示词可用于重新绘制图像 - 只能上传 jpg/png 文件</li>   <li>图片大小不可超过10MB</li> '
    , version: '版本'
    , size: '图片尺寸'
    , blendInfo: '使用说明:  <li>混图需要2-6张图片、请注意张数</li> <li>单张图片大小不可大于5M </li><li>图片顺序越前，权重越高</li><li>建议把你最想融合的图片放在最前面</li> '
    , blendStart: '开始合成'
    , no2add: '请勿重复添加图片'
    , add2more: '请添加两张以上图片'
    , no1m: '图片大小不能超过{m}M'
    , imgExt: '图片仅支持jpg,gif,png,jpeg格式'
  },
  mj: {
    setOpen: 'OpenAI 相关',
    setOpenPlaceholder: '必须包含 http(s)://'
    , setOpenUrl: 'OpenAI接口地址'
    , setOpenKeyPlaceholder: '使用自定义 OpenAI Key 绕过密码访问限制'
    , setMj: 'Midjourney 相关'
    , setMjUrl: 'Midjourney接口地址:'
    , setMjKeyPlaceholder: '使用自定义 Api Secret 绕过密码访问限制'
    , setUploader: '上传相关'
    , setUploaderUrl: '上传地址:'
    , setBtSave: '保存'
    , setBtBack: '恢复默认'

    ,
    redraw: '局部重绘'
    , fail1: '客官不要太急嘛，正在加载呢'
    , success1: '图片刷新成功！'
    , high_variation: '强变化'
    , low_variation: '弱变化'
    , p15: '变焦1.5倍'
    , p20: '变焦2倍'
    , p100: '方正'

    , retry: '重分析'
    , pan_left: '向左'
    , pan_right: '向右'
    , pan_up: '向上'
    , pan_down: '向下'
    , up2: '高清2倍'
    , up4: '高清4倍',

    thinking: '思考中...'
    , noReUpload: '不能重复上传'
    , uploading: '上传中...'
    , uploadSuccess: '上传成功'
    , uploadFail: '上传失败:'
    , upPdf: '<span>上传图片、附件<br/>能上传图片、PDF、EXCEL等文档</span><p>支持拖拽</p>'
    , upImg: '<span><b>上传图片</b><br/>会自动调用 gpt-4-vision-preview 模型<br>注意：会有额外的图片费用<br/>格式: jpeg jpg png gif</span><p>支持拖拽</p> <p class="pt-2"><b>上传MP3 MP4</b> <br>会自动直接调用 whisper-1 模型<br>格式有：mp3 mp4 mpeg mpga m4a wav webm</p>'
    , clearAll: '清参数'
    , czoom: '自定义'
    , customTitle: '自定义变焦'
    , zoominfo: '修改zoom值,范围在 1.0~2.0 默认设置为1.8',

    modleSuccess: '模型加载成功'
    , setingSuccess: '设置成功'

    , tokenInfo1: '剩余Tokens = 模型长度 - 角色设定 - 上下文(会话历史) - 回复数 - 当前输入'
    , tokenInfo2: '角色设定留空，系统会给一个默认的'
    , noSuppertModel: '刷新，暂不支持此模型！'
    , failOcr: '识别失败'
    , remain: '剩:'

    , totalUsage: '订阅总额'
    , disableGpt4: '已禁用GPT4'
    , setTextInfo: 'OpenAi Api Key 错误，点击这里重新'

    , attr1: '附'
    , ulink: '原图链接'
    , copyFail: '复制失败'
    , tts: 'TTS 文本转语音'
    , fail: '发生错误'
    , noSupperChrom: '浏览器不支持！'
    , lang: '语音'
    , ttsLoading: '语音转化...'
    , ttsSuccess: '转化成功'
    , micIng: '正在录音，说点什么...'
    , mStart: '开始'
    , mPause: '暂停'
    , mGoon: '继续'
    , mRecord: '重录'
    , mPlay: '播放'
    , mCanel: '取消'
    , mSent: '发送'

    , findVersion: '发现更新版本'
    , yesLastVersion: '已是最新版本'
    , infoStar: 'OpenFlower 采用 OF-NC-SA-1.0：允许内部自用和二次开发，禁止商业化，对外提供须公开对应源码。'
    , setBtSaveChat: '仅保存会话'
    , setBtSaveSys: '保存至系统'

    , wsrvClose: '关闭 wsrv'
    , wsrvOpen: '开启 wsrv'

    , temperature: '随机性'
    , temperatureInfo: '(temperature)值越大，回复越随机'
    , top_p: '核采样'
    , top_pInfo: '(top_p)与随机性类似，但不要和随机性一起更改 '
    , presence_penalty: '话题新鲜度  '
    , presence_penaltyInfo: '(presence_penalty)值越大，越有可能扩展到新话题'
    , frequency_penalty: '频率惩罚度'
    , frequency_penaltyInfo: ' (frequency_penalty)值越大，越有可能降低重复字词'

    , tts_voice: 'TTS 语音人物'
    , typing: '正在输入'

    , authErro: '授权失败'
    , authBt: '请重新输入授权访问密码'

    , micWhisper: 'Whisper语音识别'
    , micAsr: '即时识别'
    , micRec: '开始录音,请说话！2秒内无声音将自动关闭'
    , micRecEnd: '录音已结束'

  },

  // 顶部菜单翻译
  menu: {
    chat: '对话',
    explore: '探索',
    draw: '绘画',
    canvas: '画布',
    projects: '项目',
    market: '市场',
    knowledge: '知识库',
    gallery: '画廊',
    share: '分享',
    aitools: 'AI工具箱',
    update: '更新',
    news: '动态',
    script: '故事',
  },
  // 用户中心
  userCenter: {
    accountManagement: '账号管理',
    welcome: '欢迎您',
    subscription: '订阅套餐',
    myRights: '我的权益',
    myMessages: '我的消息',
    featureInDevelopment: '功能正在开发中',
    contactService: '联系客服',
    joinCommunity: '加入社群一起进步',
    signInReward: '签到奖励',
    notification: '消息通知',
    adminPanel: '管理后台',
    loginForCredits: '登录可领取免费算力',
    downloadClient: '下载客户端',
    themeSwitch: '主题切换',
    accountSettings: '账户管理',
    openMembership: '开通会员',
    login: '登录',
    logout: '退出登录',
    myWallet: '我的钱包',
    personalCenter: '个人中心',
    credits: '算力',
    creditsExpire: '其中{count}在{date}内过期',
    // 订阅相关
    chooseYourPlan: '选择你的套餐',
    monthly: '连续包月',
    yearly: '连续包年',
    buyCredits: '购买算力',
    discount60: '6折',
    discount50: '5折',
    bestValue: '最划算',
    currentVersion: '当前版本',
    activated: '已开通',
    premiumService: '尊享服务',
    perYear: '每年',
    perMonth: '每月',
    freeBasicFeatures: '免费使用基础功能',
    permanentValid: '永久有效 · 随时充值',
    contactUs: '联系我们',
    renew: '续费',
    selectPlan: '选择此套餐开通',
    monthlyCredits: '每月赠送算力',
    yearlyCredits: '每年赠送算力',
    customCreditsPool: '根据您的业务需求定制专属算力池',
    generateUpTo: '最多生成 {images} 张图片或 {videos} 个视频',
    // 企业定制
    enterpriseCustom: '企业定制合作',
    customPrice: '定制',
    asNeeded: '按需定制',
    dedicatedCreditsPool: '专属算力池',
    apiIntegration: 'API接口对接',
    privateDeployment: '私有化部署',
    enterpriseSLA: '企业级SLA保障',
    // 账号设置
    notLoggedIn: '未登录',
    defaultSign: '我是一台基于深度学习和自然语言处理技术的 AI 机器人，旨在为用户提供高效、精准、个性化的智能服务。',
    updateSuccess: '更新成功',
    basicInfo: '基本信息',
    accountSecurity: '账户安全',
    nickname: '昵称',
    enterNickname: '请输入昵称',
    saveChanges: '保存修改',
    oldPassword: '原密码',
    enterOldPassword: '请输入原密码',
    newPassword: '新密码',
    enterNewPassword: '请输入新密码',
    confirmPassword: '确认密码',
    reenterNewPassword: '请再次输入新密码',
    changePassword: '修改密码',
    phoneNumber: '手机号',
    enterPhoneNumber: '请输入手机号',
    setLoginPassword: '设置登录密码',
    confirmLoginPassword: '确认登录密码',
    bindAndSetPassword: '绑定并设置密码',
    passwordMinLength: '密码最短长度为6位数',
    passwordMaxLength: '密码最长长度为30位数',
    enterPassword: '请输入密码',
    reenterPassword: '请再次输入密码',
    passwordMismatch: '两次密码输入不一致',
    invalidPhoneFormat: '手机号格式错误',
    passwordUpdateSuccess: '密码更新成功、请重新登录系统！',
    modifySuccess: '修改成功!',
    usernameRequired: '请输入用户名',
    // 我的权益/钱包
    creditsBalance: '算力余额',
    points: '点',
    currentPlanExpiry: '当前套餐 / 到期时间',
    notActivated: '未开通',
    enterRedeemCode: '请输入卡密兑换码',
    redeemNow: '立即兑换',
    subscribe: '开通会员',
    rechargeRecords: '充值记录',
    usageRecords: '消费记录',
    orderId: '订单编号',
    rechargeType: '充值类型',
    creditsAmount: '算力额度',
    validPeriod: '有效期',
    rechargeTime: '充值时间',
    time: '时间',
    type: '类型',
    changeAmount: '变动数量',
    remark: '备注',
    pleaseEnterCode: '请先填写卡密！',
    redeemSuccess: '卡密兑换成功、祝您使用愉快！',
    purchasePackage: '套餐购买',
    basicModelQuota: '基础模型额度',
    advancedModelQuota: '高级模型额度',
    artQuota: '艺术额度',
    buyPackage: '购买套餐',
    permanent: '永久',
    // 团队设置
    teamSettings: '团队设置',
    editName: '修改名称',
    inviteMembers: '邀请成员',
    owner: '所有者',
    teamMembersLimit: '团队人数限制：{count}人',
    membersUsage: '成员数: {current}/{max}',
    teamFull: '团队已满员',
    currentUser: '当前用户',
    avatar: '头像',
    username: '用户名',
    role: '角色',
    joinTime: '加入时间',
    actions: '操作',
    remove: '移除',
    noMembers: '暂无成员',
    teamsJoined: '我加入的团队',
    teamOwner: '所有者：',
    myRole: '我的角色：',
    searchUserPlaceholder: '输入用户名或手机号（精确匹配）',
    search: '搜索',
    userNotFound: '未找到匹配的用户',
    add: '添加',
    renameTeam: '重命名团队',
    enterNewTeamName: '输入新的团队名称',
    save: '保存',
    addSuccess: '添加成功',
    addFailed: '添加失败',
    removed: '已移除',
    removeFailed: '移除失败',
    teamNameEmpty: '团队名称不能为空',
    teamIdNotFound: '未获取到团队ID，无法重命名',
    teamNameUpdated: '团队名称已更新',
    renameFailed: '重命名失败',
    me: '我的',
    myTeam: '我的团队',
    defaultTeamName: '{name}的团队',
    rechargeTypes: {
      1: '注册赠送',
      2: '受宜人赠送',
      3: '推荐赠送',
      4: '卡密充值',
      5: '管理赠送',
      6: '扫码充值',
      7: '退回余额',
      8: '签到奖励',
    },
    usageTypes: {
      CHAT: '对话',
      PAINT: '绘图',
      CANVAS: '画布',
      AGENT: '应用',
      VIDEO: '视频',
      MUSIC: '音乐',
      PROMPT_OPTIMIZE: '提示词优化',
    },
    days_count: '{n}天',
    // 操作人 & 导出
    operator: '操作人',
    operatorFilterPlaceholder: '输入操作人名称筛选',
    exportRecords: '导出记录',
    exportSuccess: '导出成功',
    // 消费汇总
    dimensionDetail: '明细',
    dimensionByProject: '按项目',
    dimensionByCanvas: '按画布',
    dimensionByOperator: '按操作人',
    periodToday: '今日',
    periodWeek: '本周',
    periodMonth: '本月',
    periodAll: '全部',
    summaryTotalCalls: '总调用次数',
    summaryTotalAmount: '总消耗积分',
    summaryProjectName: '项目',
    summaryCanvasName: '画布',
    summaryBelongsTo: '所属项目',
    summaryCallCount: '调用次数',
    noProjectName: '未命名项目',
    noCanvasName: '未命名画布',
    noProject: '未归属项目',
    teamActions: {
      operator: '团队成员操作',
    },
  },
  auth: {
    activationTitle: '验证您的邀请码',
    activationSubtitle: '请输入您获取的8位专属激活码',
    verifyCode: '开始验证',
    verifying: '验证中...',
    backToLogin: '返回登录',
    getInviteCode: '获取邀请码',
    enterCodeTip: '请填写激活码',
    unlockSuccess: '激活成功',
    verifyFailed: '验证失败',
    getTaskTitle: '获取内测资格',
    step1Title: '第 1 步：领取任务',
    step1Desc: '点击下方按钮随机复制一条推荐文案发布至小红书。',
    copyAndDownload: '随机复制文案',
    copied: '已复制到剪贴板',
    step2Title: '第 2 步：提交凭证',
    step2Placeholder: '请粘贴您发布的小红书笔记链接...',
    verifyLink: '提交并核查',
    verifyingLink: '正在联网核查笔记有效性...',
    step3Title: '验证成功！',
    step3Desc: '您的内测资格已确认，点击下方按钮立即开启创作之旅。',
    claimAndActivate: '立即激活账号',
    backToVerify: '返回输入激活码',
    linkInvalid: '请输入有效的小红书笔记链接',
  },
  canvasHome: {
    hero: {
      title1: '让创想',
      title2: '瞬间跃然屏上',
      subtitle: '无限创意空间 · 从图像生成到专业视频制作',
      createNow: '立即创作'
    },
    bento: {
      unleash: '释放创作潜能',
      empower: '使用下一代 AI 工具提升您的工作效率',
      cinematic: '电影级视频',
      videoGen: 'AI 视频生成',
      videoDesc: '将脚本瞬间转化为电影级画面',
      visualDesign: '视觉设计',
      commercial: '商业视觉',
      commercialDesc: '一键生成高质量海报物料',
      consistency: '风格一致性',
      virtualModel: '虚拟模特',
      modelDesc: '保持角色一致性的专属模特',
      toolkit: '专业工具箱',
      advancedWorkflow: '高级工作流',
      toolkitDesc: '抠图、高清放大、局部重绘等专业工具',
      workflow: '工作流',
      lovagents: `${DEFAULT_SITE_NAME} 工作流`,
      storyDesc: '在这个无限空间中，与 AI 一起讲述您的故事'
    },
    workflow: {
      title: '重塑创作边界，构建无限可能',
      orchestration: '掌控创意流转',
      node1Label: 'NODE_01 :: INSTANT',
      node1Title: '即时创作反馈',
      node1Desc: '无需等待整条工作流闭环。在无限画布中，您可以随时触发任意单一节点并立即获取反馈。这种“所见即所得”的原子化创作方式，让您可以根据每个结果快速调整路径，让交互效率提升数倍。',
      node2Label: 'NODE_02 :: FLOW',
      node2Title: '资产全链路复用',
      node2Desc: '资产是流动的，更是可复用的。一张参考图可以瞬间化为精准的提示词，继而驱动高清视频节点的生成。通过智能连接，您的提示词、图片与视频资产在画布上形成有机整体，最大化每一份素材的使用价值。',
      node3Label: 'NODE_03 :: STORY',
      node3Title: '剧本与视听联动',
      node3Desc: '全新上线的故事功能支持根据蓝本深度拆解剧本。这些剧本资产会自动同步至资产库，并能一键导入画布进行视觉化创作。从文字灵感到分镜落地，我们为您构建了最完整的内容创作闭环。',
      node4Label: 'NODE_04 :: SOP',
      node4Title: '团队协作与影响力',
      node4Desc: '将优秀的画布流程沉淀为团队标准 SOP，极大降低复刻门槛。通过项目文件夹高效组织不同课题，并将杰作发布至 Explore 精选推荐区，让您的专业影响力在工作室与全球创作者社区中持续发酵。'
    },
    pricing: {
      title: '灵活多样的套餐方案',
      subtitle: '为每个团队提供灵活的计划'
    },
    cta: {
      ready: '准备好开始创作了吗？',
      join: '加入数万名创作者的行列，使用最先进的 AI 工具释放您的想象力。',
      start: '立即创作'
    }
  },

  canvas: {
    // 项目列表页
    projects: {
      searchPlaceholder: '搜索画布名',
      sortNewest: '最近更新',
      sortOldest: '最早更新',
      createCanvas: '创建画布',
      loadedAll: '已加载全部',
      loading: '正在加载...',
      loadMore: '下滑以加载更多',
      setCover: '设置封面',
      delete: '删除',
      confirmDelete: '确认删除',
      deleteWarning: '删除后不可恢复，确认删除该画布？',
      cancel: '取消',
      deleted: '已删除',
      deleteFailed: '删除失败，请稍后重试',
      createFailed: '创建失败，请稍后重试',
      uploadFirst: '请先上传图片',
      coverUpdated: '封面已更新',
      coverUpdateFailed: '更新封面失败，请稍后重试',
      clickUpload: '点击上传封面',
      confirmUpdate: '确认更新',
      private: '私有',
      untitledCanvas: '未命名画布',
      untitledTeam: '未命名团队',
      // 相对时间
      justNow: '刚刚',
      minutesAgo: '{n}分钟前',
      hoursAgo: '{n}小时前',
      daysAgo: '{n}天前',
      monthsAgo: '{n}月前',
      yearsAgo: '{n}年前',
      // 项目相关
      myDrafts: '我的草稿',
      myProjects: '我的项目',
      allProjects: '全部项目',
      searchProject: '搜索项目...',
      searchCanvas: '搜索画布...',
      createProject: '新建项目',
      canvasCount: '个画布',
      projectCreated: '项目创建成功',
      deleteProject: '删除项目',
      confirmDeleteProject: '确定要删除该项目吗？项目内的画布将被移入默认文件夹。',
      projectDeleted: '项目已删除',
      projectRenamed: '项目重命名成功',
      rename: '重命名',
      deleteCanvas: '删除画布',
      confirmDeleteCanvas: '确定要删除该画布吗？',
      createProjectSpace: '新建项目空间',
      projectName: '项目名称',
      projectNamePlaceholder: '例如：电商营销海报生成...',
      projectDescription: '项目简介 (可选)',
      projectDescriptionPlaceholder: '简单描述一下这个项目的用途...',
      coverTheme: '封面主题色',
      createProjectButton: '创建项目',
      renameProject: '重命名项目',
      renameProjectPlaceholder: '输入新项目名称...',
      confirm: '确定',
      setCoverTitle: '设置封面',
      clickToUpload: '点击上传',
      // 操作相关
      moreActions: '更多操作',
      close: '关闭',
      moveToProject: '移动到项目',
      editTitle: '编辑标题',
      editCanvasTitle: '编辑画布标题',
      canvasTitle: '画布标题',
      canvasTitlePlaceholder: '输入画布标题...',
      moveCanvasTo: '移动画布到...',
      confirmMove: '确认移动',
      canvasTitleUpdated: '画布标题已更新',
      updateFailed: '更新失败，请稍后重试',
      moveSuccess: '移动成功',
      // 回收站相关
      trashBin: '回收站',
      trashDescription: '已删除的画布可在此处恢复或永久删除',
      trashEmpty: '回收站为空',
      restore: '恢复',
      restored: '已恢复',
      restoreFailed: '恢复失败',
      permanentDelete: '永久删除',
      confirmPermanentDelete: '永久删除后无法恢复，确定要删除吗？',
      deletedAt: '删除时间',
    },
    // 探索页
    explore: {
      search: '搜索...',
      hotTags: '热门',
      clearFilter: '清除筛选',
      noMore: '没有更多作品了',
      untitled: '未命名',
      noDescription: '暂无描述',
      updated: '更新',
      creator: '创作者',
      preview: '预览画布',
      copyLink: '复制链接',
      linkCopied: '链接已复制到剪贴板',
      copyFailed: '复制失败',
      cannotGetLink: '无法获取链接',
    },
    categories: {
      all: '全部',
      video: '视频',
      image: '图片',
      text: '文本',
      music: '音乐',
      workflow: '工作流',
      script: '故事',
    },
    // 画布节点
    nodes: {
      // 节点类型
      text: '文本',
      image: '图片',
      video: '视频',
      music: '音乐',
      note: '便签',
      comment: '评论',
      audio: '音频',
      // 节点操作
      delete: '删除',
      edit: '编辑',
      save: '保存',
      cancel: '取消',
      confirm: '确认',
      fullscreenPreview: '全屏预览',
      uploading: '正在上传',
      upload: '上传',
      download: '下载',
      hd: '高清',
      videoEnhance: '高清增强',
      videoEnhanceHint: '将现有视频增强为新的高清副本，单独计费。',
      videoEnhanceGuide: '先上传或生成视频，再在节点工具栏选择「高清增强」和目标分辨率。',
      upscale2x: '放大 2x',
      upscale4x: '放大 4x',
      segment: '抠图',
      snapshot: '抽帧',
      crop: '裁切',
      expand: '扩图',
      split: '切图',
      collage: '拼图',
      noUpstreamImages: '上级节点没有图片',
      layerUp: '上移一层',
      layerDown: '下移一层',
      multiAngleAdjust: '多角度',
      setAsCover: '设置为封面',
      setAsCoverNoImage: '该节点没有可用图片',
      setAsCoverSuccess: '已设置为画布封面',
      setAsCoverError: '设置封面失败,请稍后重试',
      removeWatermark: '去水印',
      asset: '资产',
      markResolved: '标记为已解决',
      // 状态文本
      generating: '正在生成',
      generatingPercent: '正在生成{n}%',
      enterContent: '请输入内容',
      newTextContent: '双击编辑内容',
      // 评论相关
      send: '发送',
      enterComment: "输入评论（支持 {'@'} 成员）",
      user: '用户',
      confirmDelete: '确认删除',
      deleteCommentWarning: '该评论已标记为已解决，是否移除画布上的评论锚点？',
      deleteText: '删除',
      keepText: '保留',
      noImage: '当前节点没有图片',
      multiAngleTip: '拖拽旋转，滚轮缩放；参数将用于多角度模型调用',
      horizontalAngle: '水平角',
      verticalAngle: '垂直角',
      zoom: '变焦',
      viewFront: '正视',
      viewBack: '后视',
      viewLeft: '左视',
      viewRight: '右视',
      viewTop: '俯视',
      viewBottom: '仰视',
      confirmGenerate: '确定生成',
      multiAngleResult: '多角度结果',
      multiAngleSuccess: '多角度生成完成',
      // 面板相关
      referenceImage: '参考图',
      selectModel: '选择模型',
      enterPrompt: '请输入生成提示词',
      description: '描述',
      consume: '消耗',
      duration: '时长',
      free: '免费',
      model: '模型',
      // 音乐相关
      instrumental: '纯音乐',
      withLyrics: '有歌词',
      enterSongNameAndLyrics: '请输入歌曲名称和歌词',
      enterSongName: '请输入歌曲名称',
      enterLyrics: '请输入歌词',
      // 音乐分类
      musicCategory: {
        modern: '现代流行',
        folk: '民谣',
        electronic: '电子',
        classical: '古典',
        country: '乡村',
        rock: '摇滚',
        jazz: '爵士',
        rap: '说唱',
        soul: 'Soul',
        dj: 'DJ嗨曲',
        hiphop: 'Hip-Hop',
        rnb: 'R&B',
      },
      // 资产分类
      assetCategory: {
        role: '主体库',
        scene: '场景',
        prop: '道具',
        prompt: '提示词',
      },
      // 其他
      images: '张',
      featureInDevelopment: '{feature}功能开发中，敬请期待',
      textToolbar: {
        heading1: '标题 1',
        heading2: '标题 2',
        heading3: '标题 3',
        heading4: '标题 4',
        paragraph: '正文',
        bold: '加粗',
        italic: '倾斜',
        orderedList: '有序列表',
        unorderedList: '无序列表',
        divider: '分割线',
        copyAll: '复制全部',
        fullscreen: '全屏编辑',
        copySuccess: '已复制全部内容',
        copyFailed: '复制失败',
      },
    },
    cropper: {
      title: '图片裁切',
      ratio: '宽高比',
      free: '自由比例',
      custom: '自定义比例',
      width: '宽',
      height: '高',
      format: '输出格式',
      quality: '输出质量',
      zoomIn: '放大',
      zoomOut: '缩小',
      reset: '重置',
      noImage: '当前节点没有图片',
      cropResult: '裁切结果',
      expandResult: '扩图结果',
      confirmCrop: '确定裁切',
      confirmExpand: '确定扩图',
      uploadFailed: '上传失败，已使用本地临时图',
      cropFailed: '裁切失败，请重试',
    },
    collage: {
      ratio: '比例',
      addHint: '要添加图片，请回到画布，将图片节点连到「拼图」节点。',
      loadFailed: '图片加载失败，请检查原图后重新打开拼图。',
    },
    split: {
      title: '切图',
      auto: '自动',
      manual: '手动',
      rows: '行',
      cols: '列',
      outerInset: '去四周边距',
      tileInset: '去中间间隔',
      outputType: '格式',
      outputQuality: '质量',
      confirm: '开始切图',
      autoDetecting: '正在识别...',
      autoFailed: '自动识别失败，请切换手动',
    },
    // 评论面板
    commentsPanel: {
      // 筛选选项
      all: '全部',
      open: '未解决',
      resolved: '已解决',
      // 节点相关
      unlinked: '未关联',
      unlinkedNode: '未关联节点',
      node: '节点',
      // 状态
      statusResolved: '已解决',
      statusOpen: '未解决',
      statusDeleted: '已删除',
      // 其他
      noComments: '暂无评论',
    },
    // 画布顶部工具栏
    toolbar: {
      // 团队算力
      team: '团队',
      teamPower: '团队算力',
      teamPowerTooltip: '团队算力：{sum}算力（不消耗个人算力）',
      teamPowerWithExpiry: '{sum}算力，其中{mem}在{exp}内过期',
      saved: '已保存',
      rename: '重命名',
      // 评论
      comments: '评论',
      showAllComments: '展示全部评论',
      // 共享
      share: '共享',
      teamShare: '团队共享',
      teamShareDescription: '团队成员可以在"与我共享"页面访问此画布',
      shareRules: '共享规则',
      shareEnabled: '共享开启：团队所有成员可访问和编辑',
      shareDisabled: '共享关闭：仅所有者可访问（仍显示于团队列表）',
      // 发布
      publishToFeatured: '发布到精选展台',
      publish: '发布',
      publishDescription: '将您的作品发布到首页精选池，让更多创作者看到您的创意！优秀作品将获得官方推荐。',
      publishWork: '发布作品',
      coverUpload: '封面上传',
      noCover: '暂无封面',
      changeCover: '更换封面',
      clickToUpload: '点击上传',
      videoUpload: '视频上传',
      noVideo: '暂无视频',
      snapshotSuccess: '抽帧成功',
      changeVideo: '更换视频',
      workCategory: '作品分类',
      workName: '作品名称',
      workNamePlaceholder: '给作品起个好听的名字',
      workDescription: '作品描述',
      workDescriptionPlaceholder: '介绍一下您的创作思路...',
      publicWork: '公开作品',
      allowViewAndRemix: '允许查看和 Remix',
      copy: '复制',
      workTags: '作品标签',
      pressEnterToAdd: '回车添加',
      enterTag: '输入标签...',
      cancel: '取消',
      publishing: '发布中...',
      confirmPublish: '确认发布',
      coverUploadSuccess: '封面上传成功',
      videoUploadSuccess: '视频上传成功',
      uploadFailed: '上传失败',
      uploadError: '上传出错',
      enterWorkName: '请输入作品名称',
      publishSuccess: '发布成功！您的作品已发布。',
      publishFailed: '发布失败，请重试',
      removedFromFeatured: '已从精选展台移除',
    },
    // 左侧工具栏
    leftToolbar: {
      // 文本相关
      generateText: '生成文字',
      videoToText: '视频转文字',
      imageToText: '图片转文字',
      audioToText: '音频转文字',
      videoToTextPrompt: '仔细分析这个视频。描述关键主体、它们的动作、环境以及整体氛围。基于此分析，创建一个详细而生动的提示词，以便文本到视频AI可以用它来生成一个新的、相似的视频。提示词应该是一个简洁的段落。重要提示：你的整个回复必须只使用中文，不要包含任何英文内容。',
      imageToTextPrompt: '仔细分析这张图片。描述关键主体、构图、色彩、风格以及整体氛围。基于此分析，创建一个详细而生动的提示词，以便文本到图像AI可以用它来生成一张新的、相似的图片。提示词应该是一个简洁的段落。重要提示：你的整个回复必须只使用中文，不要包含任何英文内容。',
      audioToTextPrompt: '仔细分析这个音频。描述声音主体、内容、语气与情绪、场景与氛围。基于此分析，创建一个详细而生动的提示词，以便文本到音频AI可以用它来生成一个新的、相似的音频。提示词应该是一个简洁的段落。重要提示：你的整个回复必须只使用中文，不要包含任何英文内容。',
      note: '便签',
      // 图片相关
      generateImage: '生成图片',
      hdImage: '高清图片',
      segment: '抠图',
      // 视频相关
      generateVideo: '视频生成',
      hdVideo: '视频高清',
      videoCompose: '视频合成',
      // 音频/音乐相关
      audioClone: '音频克隆',
      audioCompose: '音频合成',
      generateMusic: '音乐生成',
      // 其他按钮
      workflow: '工作流',
      template: '模板',
      asset: '资产',
      history: '历史记录',
      comments: '评论',
      // 模式切换
      panMode: '拖动模式 (点击切换为框选)',
      selectMode: '框选模式 (点击切换为拖动)',
      // 缩放相关
      zoomOut: '缩小',
      zoomIn: '放大',
      zoomInCanvas: '放大画布',
      zoomOutCanvas: '缩小画布',
      fitContent: '显示全部',
      zoomTo10: '缩放至 10%',
      zoomTo50: '缩放至 50%',
      zoomTo100: '缩放至 100%',
      zoomTo200: '缩放至 200%',
      // 右键菜单（空白处）
      newTextNode: '新建文本节点',
      newImageNode: '新建图片节点',
      newVideoNode: '新建视频节点',
      newMusicNode: '新建音乐节点',
      addNode: '添加节点',
      upload: '上传',
      saveToMyAssets: '保存到我的资产',
      newNote: '新建便签',
      addComment: '添加评论',
      createFromAsset: '从资产中创建',
      undo: '撤销',
      redo: '重做',
      // 节点右键菜单
      copy: '复制',
      paste: '粘贴',
      duplicate: '副本',
      selectFromAsset: '从资产选择',
      delete: '删除',
      deleteEdge: '删除连接线',
      viewHistory: '查看画布自动存储的历史记录',
      detectSizeAfterLoad: '加载后识别',
      unknownSize: '未知尺寸',
      closePreview: '关闭',
      // 面包屑导航
      backToProject: '返回项目',
      // 引导提示
      addNodeToStart: '添加一个节点开始创作',
      textNode: '文本节点',
      imageNode: '图片节点',
      videoNode: '视频节点',
      audioNode: '音频',
      moveCanvasHint: '需要移动画布，可以滑动[鼠标滚轮]或者按住[空格]同时拖拽鼠标',
      emptyViewportHint: '当前视窗没有节点，可点击按钮快速回到内容区域',
      backToContent: '回到节点',
      // 粘贴相关
      pasteImage: '粘贴图片',
      pasteVideo: '粘贴视频',
      pasteText: '粘贴文本',
      // 其他
      previewLinkCopied: '已复制预览链接',
      // 其他
      untitledCanvas: '未命名画布',
      collaborator: '协作者',
      nodeBeingEdited: '该节点正在被协作者编辑',
      shortcuts_tip: "提示：按住空格平移，Ctrl + 滚轮缩放",
      shortcuts_title: "键盘快捷键",
      shortcuts: {
        nav_section: "画布导航",
        edit_section: "编辑与选择",
        history_section: "历史记录",
        pan_canvas: "平移画布",
        zoom: "缩放",
        zoom_in_out: "放大/缩小",
        zoom_to_100: "缩放至 100%",
        select_node: "选择节点",
        multi_select: "多选",
        copy_node: "复制节点",
        paste_node: "粘贴节点",
        delete_node: "删除节点",
        undo: "撤销",
        redo: "重做",
        hold_space: "按住空格",
        drag: "拖拽",
        scroll: "滚轮",
        click: "点击"
      }
    },
    templates: {
      title: '模板市场',
      subtitle: '选一个模板,5 分钟上手画布',
      empty: '暂无模板,等运营准备中...',
      loading: '加载中...',
      useError: '应用模板失败,请稍后重试',
      publishTitle: '发布到模板',
      publishHint: '提交后模板默认下架,运营审核通过后才会出现在模板市场。',
      pickCategory: '请先选择一个分类',
      uploadCover: '请上传模板封面',
      confirmPublish: '提交发布',
      submitting: '提交中...',
      submitSuccess: '提交成功,等待运营审核上架',
      submitError: '提交失败,请稍后重试',
      publishToTemplate: '发布到模板',
	    },
	    multiSelectToolbar: {
      selected: '已选择 {count} 个节点',
      copy: '复制',
      batchDownload: '批量下载',
      saveAssets: '保存到资产',
      savedAssets: '已保存 {count} 个资产',
      saveAssetsFailed: '保存资产失败，请稍后再试',
      noAssetSavable: '所选节点中没有可保存到资产的内容',
      arrange: '排列',
      copied: '已复制 {count} 个节点，可在不同画布里粘贴',
      downloading: '开始下载 {count} 个文件',
      noDownloadable: '所选节点中没有可下载的内容',
      autoLayoutFailed: '自动布局失败，请稍后再试',
      autoLayout: '自动布局',
      smartLayout: '智能布局',
      group: '成组',
      ungroup: '解散成组',
      alignLeft: '左对齐',
      alignRight: '右对齐',
      alignTop: '上对齐',
      alignBottom: '下对齐',
      distributeHorizontal: '水平排列',
      distributeVertical: '垂直排列',
      lockedSkipped: '有 {count} 个节点正在被协作者编辑，已跳过',
    },
    // 资产管理弹窗
    assetManager: {
      title: '资产管理',
      recent: '最近使用',
      mine: '我的资产',
      team: '团队资产',
      public: '公共资产',
      all: '全部',
      searchPlaceholder: '搜索标题或标签...',
      noAssets: '暂无资产',
      // 创建/编辑资产弹窗
      createAsset: '创建资产',
      editAsset: '编辑资产',
      titleLabel: '标题',
      titlePlaceholder: '请输入标题（可选）',
      category: '分类',
      nodeType: '节点类型',
      content: '内容',
      textContentPlaceholder: '请输入文本内容...',
      mediaUrlPlaceholder: '请输入媒体 URL (https://...)',
      upload: '上传',
      uploadSuccess: '上传成功',
      uploadFailed: '上传失败',
      uploadError: '上传出错',
      unknownError: '未知错误',
      uploadLimit: '最多上传3张',
      subjectImageRequired: '请至少上传1张主体图片',
      tags: '标签',
      tagInputPlaceholder: '输入标签后按回车添加',
      settings: '设置',
      setPublic: '设为公开',
      teamAsset: '团队资产',
      removeFromTeam: '已移出团队资产',
      cancel: '取消',
      save: '保存',
      noTitle: '无标题',
      noTags: '无标签',
    },
    // 历史记录弹窗
    historyManager: {
      // 标签页
      imageRecords: '图片记录',
      audioRecords: '音频记录',
      videoRecords: '视频记录',
      imageGenList: '图片生成列表',
      imageProcList: '图片处理列表',
      // 搜索
      searchPlaceholder: '搜索标题',
      // 状态
      inProgress: '进行中',
      generationFailed: '生成失败',
      failedRecord: '失败记录',
      userCancelled: '用户主动取消',
      // 操作
      cancelTask: '取消任务',
      delete: '删除',
      cancel: '取消',
      confirmDelete: '确认删除该记录？',
      preview: '预览',
      addToCanvas: '添加到画布',
      generationTime: '生成时间',
      prompt: '提示词',
      imageSize: '尺寸',
      noPrompt: '暂无提示词',
      detectSizeAfterLoad: '加载后识别',
      unknownSize: '未知尺寸',
      closePreview: '关闭',
      // 错误消息
      unknownError: '生成失败（原因未知）',
      noLinkError: '生成失败（服务未返回链接）',
      // 图片处理类型
      segmentation: '抠图',
      scale: '高清',
      enhance: '高清',
      imgStyle: '风格迁移',
      colorize: '上色',
      poster: '海报',
      imageProc: '图片处理',
      process: '处理',
    },
    // 图片面板
    imagePanel: {
      refImage: '参考图',
      promptPlaceholder: '请描述你想生成的图片',
      promptPlaceholderOld: '请输入生成图片的提示词',
      imageGeneration: '图片生成',
      selectModel: '选择模型',
      power: '算力',
      free: '免费',
      powerPerImage: '算力/张',
    },
    // 视频面板
    videoPanel: {
      refImage: '参考图',
      refImageWithLimit: '参考图（最多{limit}张）',
      headFrame: '首帧',
      tailFrame: '尾帧',
      promptPlaceholder: '请描述你想生成的视频',
      promptPlaceholderOld: '请输入生成视频的提示词',
      videoGeneration: '视频生成',
      selectModel: '选择模型',
      power: '算力',
      free: '免费',
      powerPerVideo: '算力/次',
      hd: '高清',
      standard: '标准',
      highQuality: '高品质',
      sound: '声音',
      price: '价格',
      hdSwitch: '高清开关',
      fillPrompt: '请填写提示词',
      dragHere: '拖拽到此',
      shotType: '智能多镜',
      singleShot: '单镜头',
      multiShot: '多镜头',
      promptExtend: '提示词优化',
      moreParams: '更多参数',
      audioUrlPlaceholder: '连接音乐节点后自动填充',
      refVideoPlaceholder: '连接视频节点后自动填充',
      subjectLibraryTeam: '团队主体库',
      subjectLibraryMine: '我的主体库',
    },
  },

  draw: {
    qualityList: {
      general: "一般",
      clear: "清晰",
      hd: "高清",
      ultraHd: "超高清",
    },
    styleList: {
      cyberpunk: "赛博朋克",
      star: "星际",
      anime: "动漫",
      japaneseComicsManga: "日本漫画",
      inkWashPaintingStyle: "水墨画风格",
      original: "原创",
      landscape: "风景画",
      illustration: "插画",
      manga: "漫画",
      modernOrganic: "现代自然",
      genesis: "创世纪",
      posterstyle: "海报风格",
      surrealism: "超现实主义",
      sketch: "素描",
      realism: "写实",
      watercolorPainting: "水彩画",
      cubism: "立体主义",
      blackAndWhite: "黑白",
      fmPhotography: "胶片摄影风格",
      cinematic: "电影化",
      clearFacialFeatures: "清晰的面部特征",
    },
    viewList: {
      wideView: "宽视角",
      birdView: "鸟瞰视角",
      topView: "顶视角",
      upview: "仰视角",
      frontView: "正面视角",
      headshot: "头部特写",
      ultrawideshot: "超广角视角",
      mediumShot: "中景",
      longShot: "远景",
      depthOfField: "景深",
    },
    shotList: {
      faceShot: "脸部特写",
      bigCloseUp: "大特写",
      closeUp: "特写",
      waistShot: "腰部以上",
      kneeShot: "膝盖以上",
      fullLengthShot: "全身照",
      extraLongShot: "极远景",
    },
    stylesList: {
      styleLow: "低强度风格",
      styleMed: "中等强度风格",
      styleHigh: "高强度风格",
      styleVeryHigh: "非常高强度风格",
    },
    lightList: {
      coldLight: "冷光",
      warmLight: "暖光",
      hardLighting: "硬光",
      dramaticLight: "戏剧性光线",
      reflectionLight: "反射光",
      mistyFoggy: "薄雾",
      naturalLight: "自然光",
      sunLight: "阳光",
      moody: "情绪化",
    },
    versionList: {
      mjV6: "MJ V6",
      mjV52: "MJ V5.2",
      mjV51: "MJ V5.1",
      nijiV6: "Niji V6",
      nijiV5: "Niji V5",
      nijiV4: "Niji V4",
      nijiJourney: "Niji Journey",
    },
    botList: {
      midjourneyBot: "Midjourney 机器人",
      nijiJourney: "Niji Journey",
    },
    dimensionsList: {
      square: "正方形 (1:1)",
      portrait: "肖像 (2:3)",
      landscape: "风景 (3:2)",
    },
  },
  script: {
    // 导航栏
    menuName: '故事创作',
    menuTipText: '故事创作',
    // 列表页
    list: {
      title: '故事创作',
      createNew: '新建故事',
      untitled: '未命名故事',
      confirmDelete: '确认删除该故事吗？',
      deleteSuccess: '删除成功',
      deleteFailed: '删除失败',
      createSuccess: '创建成功',
      createFailed: '创建失败',
      loadFailed: '加载失败',
    },
    // 编辑页
    editor: {
      untitled: '未命名故事',
      story: '故事',
      directory: '目录',
      wordCount: '字',
      titleUpdated: '标题已更新',
      updateTitleFailed: '更新标题失败',
      openEditorFirst: '请先打开故事编辑器',
      inspirationAdded: '灵感卡片已添加',
      addFailed: '添加失败',
      importSuccess: '导入成功',
      importFailed: '导入失败',
      uploadFailed: '上传失败',
      chaptersCleared: '章节已清空',
      clearFailed: '清空失败',
      loadDetailFailed: '加载故事详情失败',
      createSuccess: '创建成功',
      createFailed: '创建失败',
      selectAtLeastOneEpisode: '请至少选择一集',
      introducedEpisodes: '已引入 {count} 集内容',
      plotNotFound: '未找到选中的剧情',
      plotNotLinked: '该剧情未关联章节范围',
      chaptersNotLoaded: '对应章节未加载，请先滚动加载章节列表',
      breakdownIntroduced: '已引入选中的拆解信息',
      selectedTextIntroduced: '已自动引入选中文本',
      chaptersIntroduced: '已引入 {count} 章原文',
      inspirationsIntroduced: '已引入 {count} 条灵感',
      materialLibrary: '创作资料库',
      originalNovel: '原文',
      aiBreakdown: 'AI拆解',
      character: '角色',
      inspirationCards: '灵感卡片',
      add: '添加',
      recordInspiration: '记录当下的灵感...',
      cancel: '取消',
      save: '保存',
      confirmDeleteInspiration: '确定删除这条灵感吗？',
      noInspirationRecords: '暂无灵感记录',
      selectOrCreateEpisode: '请在左侧选择或新建一集开始创作',
      novelOriginal: '小说原文',
      clearChapters: '清空章节',
      confirmClearChapters: '确定清空所有章节吗？清空后可以重新导入。',
      importNovel: '导入小说',
      outlineBreakdown: '大纲拆解',
      plot: '剧情',
      keyEvents: '关键事件',
      mainSideLines: '主线支线',
      refresh: '刷新',
      aiBreakdownAction: 'AI 拆解',
      characterManagement: '角色管理',
      inspirationDetail: '灵感详情',
      createdAt: '创建于',
      edit: '编辑',
      delete: '删除',
      importingChapters: '正在导入章节',
      importProgressHint: '可以关闭页面，处理会继续进行',
      selectEpisodeContent: '选择剧集内容',
      selectStartEndChapters: '请选择起始和结束章节',
      invalidChapterRange: '无效的章节范围',
      selectAtLeastOneInspiration: '请至少选择一张灵感卡片',
      selectAtLeastOneCard: '请至少选择一张卡片',
      selectInspirationCards: '选择灵感卡片',
      updateSuccess: '更新成功',
      updateFailed: '更新失败',
      deleteSuccess: '删除成功',
      deleteFailed: '删除失败',
      insertContent: '已插入内容',
      selectEpisodeFirst: '请先选择一个剧集',
      selectEpisodeToStart: '请在左侧选择一集开始创作',
      writeScriptContent: '在此处撰写故事内容...',
      episodeTitleFormat: '第{num}集',
    },
    // 角色视图
    character: {
      createNew: '新建角色',
      selectCharacterToView: '请选择左侧角色查看详情',
      createCharacter: '新建角色',
      editCharacter: '编辑角色',
      characterName: '角色名称',
      name: '姓名',
      avatarUrl: '头像URL',
      aliases: '别名 (回车分隔)',
      aliasesPlaceholder: '输入别名后回车',
      tags: '标签 (性格/身份)',
      tagsPlaceholder: '输入标签后回车',
      characterIntro: '角色介绍',
      introPlaceholder: '外貌、性格、背景等...',
      roleInScript: '剧情作用',
      rolePlaceholder: '在故事中的作用...',
      appearanceChapters: '出场章节',
      chapterLabel: '第 {id} 章',
      enterCharacterName: '请输入角色名称',
      createSuccess: '创建成功',
      updateSuccess: '更新成功',
      saveFailed: '保存失败',
      deleteSuccess: '删除成功',
      deleteFailed: '删除失败',
      selectTargetAndRelation: '请选择目标角色并填写关系',
      addRelationSuccess: '添加关系成功',
      addRelationFailed: '添加关系失败',
      deleteRelationSuccess: '删除关系成功',
      deleteRelationFailed: '删除关系失败',
      confirmDeleteCharacter: '确定要删除该角色吗？',
      edit: '编辑',
      delete: '删除',
      characterIntroTitle: '角色介绍',
      noIntro: '暂无介绍',
      roleDescription: '剧情说明',
      noDescription: '暂无说明',
      appearanceChaptersTitle: '出场章节',
      notSet: '暂未设置',
      addRelation: '添加关系',
      targetCharacter: '目标角色',
      selectRelatedCharacter: '选择关联角色',
      relationType: '关系类型',
      relationTypePlaceholder: '例如：朋友、敌人、父子...',
      relationDescription: '关系描述',
      relationDescriptionPlaceholder: '具体描述...',
    },
    // 大纲视图
    synopsis: {
      noData: '暂无数据，请点击右上角 AI 生成',
      plot: '剧情',
      event: '事件',
      mainLine: '主线',
      sideLine: '支线',
      taskSubmitted: '任务已提交',
      startFailed: '启动失败',
      paused: '已暂停',
      pauseFailed: '暂停失败',
      reset: '已重置',
      resetFailed: '重置失败',
      selectModel: '请选择模型',
      generatePlotFirst: '请先生成剧情梗概',
      keyEventsTaskSubmitted: '关键事件提取任务已提交',
      keyEventsStartFailed: '关键事件提取任务启动失败',
      keyEventsReset: '关键事件已重置',
      keyEventsResetFailed: '重置关键事件失败',
      mainSideTaskSubmitted: '主线/支线提取任务已提交',
      mainSideStartFailed: '主线/支线提取任务启动失败',
      mainSideReset: '主线/支线已重置',
      mainSideResetFailed: '重置主线/支线失败',
      completed: '已完成',
      generateFailed: '生成失败',
      processing: '进行中 {progress}%',
      pending: '排队中',
      pausedStatus: '已暂停',
      generated: '已生成',
      notGenerated: '未生成',
      step1Title: '剧情梗概',
      step2Title: '关键事件',
      step3Title: '主线支线',
    },
  },
  // 活动相关翻译
  activity: {
    title: '新人礼包',
    moreComing: '更多活动即将上线',
    invite: {
      title: '邀请好友',
      description: '分享邀请码给好友，邀请更多朋友加入内测体验。',
      earnToken: '邀请好友',
      available: '可用',
      rewardsEarned: '已获得奖励',
      loading: '加载中...',
      copy: '复制',
      usedBy: '已被 {user} 使用',
      user: '用户',
      loadFailed: '加载邀请码失败',
      emptyCode: '邀请码为空，无法复制',
      copied: '邀请码已复制到剪贴板',
      copyFailed: '复制失败：请手动复制邀请码',
    },
    share: {
      title: '分享有礼',
      description: '分享作品到社交媒体，获得额外Token奖励',
    },
    rednote: {
      title: '小红书发布任务',
      description: '在小红书发布内容，获得300积分奖励',
      step1Title: '在小红书发布，获得300积分奖励！',
      step1Description: '使用下方提供的素材和文案，在小红书发布内容',
      step2Title: '提交链接验证',
      step2Description: '发布完成后，请粘贴您的小红书链接进行验证',
      copyText: '复制文案',
      copied: '已复制',
      copyAndDownload: '一键复制并下载',
      nextStep: '已发布，下一步',
      linkInputLabel: '小红书链接',
      linkPlaceholder: '请输入您的小红书链接，例如：https://www.xiaohongshu.com/explore/xxx',
      submitAndClaim: '验证并领取奖励',
      successTitle: '验证提交成功！',
      successDescription: '积分将在审核通过后发放',
      rewardAdded: '奖励已添加到您的账户',
      noAssets: '暂无营销素材',
    },
    marketing: {
      toastTitle: '新用户福利',
      toastDesc: '立即注册即可解锁 Sora 2 生成工具的全部访问权限',
      later: '稍后再说',
      claim: '立即领取',
    },
  },

}
