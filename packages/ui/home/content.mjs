export const DEFAULT_SITE_NAME = 'KM Flower';

const homeTemplates = {
  'zh-CN': siteName => ({
    siteName,
    title: `${siteName} — 让灵感，自由生长`,
    description: `${siteName} 是一站式 AI 创作工作空间，支持 AI 对话、图像与视频生成、音乐创作、音频处理和 3D 建模。在无限画布上与团队协作，把灵感变成作品。`,
    nav: ['创作工具', '无限画布', '使用场景', '探索作品'],
    enter: '进入工作台', skip: '跳至主要内容', menu: '打开导航', language: '切换语言',
    eyebrow: '源码可用的 AI 创作工作空间',
    headline: ['让灵感，', '自由生长。'],
    intro: `从一句话、一张图，到一整个创意世界。\n在 ${siteName}，对话、图像、视频与声音，\n都能成为你下一件作品的起点。`,
    start: '开始创作', discover: '探索创作工具',
    heroNote: '多种创作方式 · 一个灵感空间',
    preview: '创作概念示意', visual: '琥珀花园', visualType: '图像创作',
    prompt: '一朵由琥珀玻璃与金属拼接而成的花',
    sound: '为灵感，配一段旋律', soundType: '音乐创作',
    connected: '在画布中连接想法',
    capabilities: '从文字到三维，让想象拥有更多表达。',
    toolsEyebrow: '01 / CREATIVE TOOLKIT',
    toolsTitle: '你的创意，不止一种形态。',
    toolsIntro: '选一个起点，开始创造。每一种能力都有独立工作室，也能与项目和画布一起使用。',
    toolAction: '打开工作室', available: '具体模型与能力以工作室配置为准',
    tools: [
      { id: 'chat', name: 'AI 对话', path: '/chat', label: 'THINK & WRITE', title: '好作品，从一个好想法开始。', description: '与 AI 一起推敲创意、整理思路、打磨文案，让模糊的想法逐渐变得清晰。', points: ['多模型对话', '角色与提示词', '会话历史管理'], prompt: '为一支「琥珀花园」短片，构思三个创意方向。', answer: '从材质、光线与声音出发：让一朵花的绽放，成为整个故事的起点。' },
      { id: 'image', name: '图像创作', path: '/image', label: 'IMAGINE & GENERATE', title: '把脑海里的画面，变成眼前的作品。', description: '用文字生成画面，或从参考图延展新的可能。继续抠图、修复与放大，把创意打磨到细节。', points: ['文生图与图生图', '局部重绘与图像处理', '生成历史与作品下载'], prompt: '琥珀玻璃花瓣，金属质感，电影级光影。' },
      { id: 'video', name: '视频创作', path: '/video', label: 'DIRECT & MOVE', title: '让静止的一瞬，拥有故事。', description: '从文字或参考图片出发生成视频，选择模型与画面参数，探索镜头、动作与氛围的更多可能。', points: ['文字与图片生成视频', '模型与画面参数选择', '任务进度与结果管理'], prompt: '镜头缓缓推进，琥珀花瓣在暖光中展开。' },
      { id: 'music', name: '音乐创作', path: '/music', label: 'COMPOSE & FEEL', title: '把情绪，写进旋律里。', description: '描述风格与氛围，让 AI 创作歌曲或纯音乐。为你的影像、故事与日常灵感，找到合适的声音。', points: ['歌曲与纯音乐生成', '歌词与风格设定', '作品试听与下载'], prompt: '温暖的氛围电子乐，细腻的钢琴，缓慢生长。' },
      { id: 'audio', name: '音频工作室', path: '/audio', label: 'SPEAK & LISTEN', title: '让文字有声音，让声音有表达。', description: '把文案转换成自然语音，或将录音整理成文字。根据模型能力选择音色，让内容更容易被听见。', points: ['文字转语音', '语音转文字', '音色选择与输出格式'], prompt: '每一个微小的灵感，都值得被听见。' },
      { id: 'modeling', name: '3D 建模', path: '/modeling', label: 'SHAPE & EXPLORE', title: '让想象，走出平面。', description: '从文字、单张图片或多视图参考创建 3D 模型，在三维视角中预览造型，继续拓展你的视觉世界。', points: ['文字、图片与多视图输入', '纹理与模型参数', '三维预览与模型下载'], prompt: '一个由琥珀与金属构成的雕塑装置。' },
    ],
    canvasEyebrow: '02 / CONNECT THE DOTS', canvasTitle: ['把灵感拼在一起，', '让创作连成一片。'],
    canvasIntro: '无限画布，是所有想法相遇的地方。把文字、图片、视频与音乐放在同一张画布上，用节点连接创作步骤，让零散素材成为有脉络的项目。',
    canvasPoints: ['自由布局与节点连接', '素材复用与项目保存', '多人协作与评论沟通'],
    canvasAction: '进入画布项目', canvasLabel: '一个灵感，更多可能',
    nodeText: '创意笔记', nodeTextBody: '以「生长」为主题，\n探索玻璃与光的关系。',
    nodeImage: '视觉探索', nodeVideo: '动态演绎', nodeMusic: '氛围配乐', canvasCaption: '工作流概念示意 · 从创意到多种表达',
    scenesEyebrow: '03 / MADE FOR YOUR IDEAS', scenesTitle: '为你的下一件作品而来。',
    scenes: [
      { n: '01', name: '品牌与视觉设计', desc: '构思品牌语言，探索主视觉，延展海报与产品图。', tags: '对话 / 图像 / 3D', link: '/image', icon: 'image' },
      { n: '02', name: '视频与内容创作', desc: '打磨创意方向，生成画面与视频，再为故事配上声音。', tags: '图像 / 视频 / 音频', link: '/video', icon: 'video' },
      { n: '03', name: '音乐与声音表达', desc: '从一句歌词、一种情绪出发，创作歌曲、配乐与旁白。', tags: '对话 / 音乐 / 音频', link: '/music', icon: 'music' },
    ],
    workspaceEyebrow: '04 / YOUR CREATIVE HOME', workspaceTitle: '创作之外，也为你准备好了。',
    workspaceIntro: '让灵感有处安放，让持续创作更加轻松。',
    workspace: [
      { icon: 'projects', title: '项目与素材', text: '管理画布项目，整理与复用素材，随时回到上一次的创作。', link: '/projects', action: '查看项目' },
      { icon: 'explore', title: '探索与模板', text: '浏览公开作品与画布模板，从别人的创意中找到新的出发点。', link: '/explore', action: '发现灵感' },
      { icon: 'account', title: '账号管理', text: '更新头像和昵称，查看当前账号可用的创作模型。', link: '/user-center', action: '管理账号' },
      { icon: 'gift', title: '邀请与奖励', text: '邀请朋友一起创作，查看推广记录，了解签到与返佣权益。', link: '/share', action: '了解邀请' },
    ],
    openTitle: '开放的创作，也有开放的底座。', openText: 'OpenFlower 采用非商业用途与公开源码许可证。允许内部使用和二次开发；对外提供时须公开完整对应源码并沿用同一协议，不得商业化。',
    sourceLink: '在 GitHub 查看源码',
    openTags: ['禁止商业化', '内部可自用', '公开须供源码'],
    faqTitle: '开始之前，你可能想了解。',
    faqs: [
      ['一定要从画布开始吗？', '不需要。你可以直接进入对话、图像、视频、音乐、音频或 3D 工作室，使用单项能力；需要组织素材、连接创作步骤时，再进入项目与画布。'],
      ['可以在画布里做什么？', '在同一空间组织文字、图片、视频与音乐，通过节点连接创作步骤，并使用项目保存、素材复用、模板和多人协作功能。'],
      ['在哪里查看可用模型？', '点击头像，进入「模型配置」查看可用模型。各工作室会显示支持的模型和参数。'],
      ['可以自行部署 OpenFlower 吗？', '可以内部部署和二次开发。免费对外提供网站、API 或分发修改版时，须公开完整对应源码并沿用 OF-NC-SA-1.0；本协议不授权收费托管、软件销售等商业化用途。'],
    ],
    finalTitle: '下一块拼图，由你创造。', finalIntro: '把脑海里的「如果」，变成眼前的「原来可以」。',
    footer: '一个空间，无限创意。', footerLinks: ['创作工作室', '画布项目', '账号管理'],
  }),
  'en-US': siteName => ({
    siteName,
    title: `${siteName} — Give your ideas room to grow`,
    description: `Chat with AI, generate images and videos, create music, edit audio and build 3D models with ${siteName}. Bring your team's ideas together on an infinite canvas.`,
    nav: ['Creative tools', 'Infinite canvas', 'Use cases', 'Explore'], enter: 'Open workspace', skip: 'Skip to main content', menu: 'Open navigation', language: 'Change language',
    eyebrow: 'THE SOURCE-AVAILABLE AI CREATIVE WORKSPACE', headline: ['Give your ideas', 'room to grow.'],
    intro: 'From a sentence or an image to a whole creative world.\nBring words, visuals, motion and sound together\nin one space built for your imagination.',
    start: 'Start creating', discover: 'Explore the tools', heroNote: 'Many ways to create. One space for your ideas.',
    preview: 'Creative concept preview', visual: 'The amber garden', visualType: 'IMAGE STUDIO', prompt: 'A flower made of amber glass and folded metal',
    sound: 'A melody for your imagination', soundType: 'MUSIC STUDIO', connected: 'Connect your ideas on canvas',
    capabilities: 'From words to worlds. Find a new way to express yourself.',
    toolsEyebrow: '01 / CREATIVE TOOLKIT', toolsTitle: 'Your ideas take many forms.', toolsIntro: 'Pick a starting point. Every tool has its own studio, with projects and a canvas to bring your work together.',
    toolAction: 'Open studio', available: 'Available models and capabilities depend on studio configuration.',
    tools: [
      { id: 'chat', name: 'AI Chat', path: '/chat', label: 'THINK & WRITE', title: 'Every great creation starts with an idea.', description: 'Think out loud with AI. Explore directions, organize your thoughts and refine your writing until a vague idea becomes a clear creative brief.', points: ['Multi-model conversations', 'Roles and prompts', 'Conversation history'], prompt: 'Explore three creative directions for a short film called The Amber Garden.', answer: 'Start with material, light and sound. Let one unfolding flower become the beginning of the story.' },
      { id: 'image', name: 'Images', path: '/image', label: 'IMAGINE & GENERATE', title: 'Bring the image in your mind into view.', description: 'Generate visuals from words or explore variations of a reference image. Refine your work with background removal, restoration and upscaling.', points: ['Text-to-image and image-to-image', 'Inpainting and image tools', 'Generation history and downloads'], prompt: 'Amber glass petals, folded metal, cinematic lighting.' },
      { id: 'video', name: 'Video', path: '/video', label: 'DIRECT & MOVE', title: 'Give a still moment a story.', description: 'Generate videos from text or reference images. Choose a model and settings to explore motion, atmosphere and new visual directions.', points: ['Text and image to video', 'Model and visual controls', 'Task progress and results'], prompt: 'A slow push in. Amber petals unfold in warm light.' },
      { id: 'music', name: 'Music', path: '/music', label: 'COMPOSE & FEEL', title: 'Turn a feeling into a melody.', description: 'Describe a style and mood to create songs or instrumental music. Find a sound for your film, your story or your next spark of inspiration.', points: ['Songs and instrumentals', 'Lyrics and style controls', 'Listen and download'], prompt: 'Warm ambient electronica, delicate piano, a feeling of growth.' },
      { id: 'audio', name: 'Audio', path: '/audio', label: 'SPEAK & LISTEN', title: 'Give your words a voice.', description: 'Turn a script into speech or a recording into text. Select the voices supported by your model and make your content heard.', points: ['Text-to-speech', 'Speech-to-text', 'Voice and format selection'], prompt: 'Every little spark of an idea deserves to be heard.' },
      { id: 'modeling', name: '3D Models', path: '/modeling', label: 'SHAPE & EXPLORE', title: 'Think beyond the flat frame.', description: 'Create 3D models from text, an image or multiple views. Preview your shape in three dimensions and add depth to your visual world.', points: ['Text, image and multiview input', 'Texture and model settings', '3D preview and downloads'], prompt: 'A sculptural installation made of amber and metal.' },
    ],
    canvasEyebrow: '02 / CONNECT THE DOTS', canvasTitle: ['Piece your ideas together.', 'See the bigger picture.'], canvasIntro: 'The infinite canvas is where your ideas meet. Arrange text, images, video and music in one space. Connect creative steps with nodes and turn scattered assets into a project with direction.',
    canvasPoints: ['Free layouts and connected nodes', 'Reusable assets and saved projects', 'Collaboration and comments'], canvasAction: 'Open canvas projects', canvasLabel: 'ONE IDEA. MORE POSSIBILITIES.',
    nodeText: 'Creative brief', nodeTextBody: 'Explore growth through\nglass, material and light.', nodeImage: 'Visual exploration', nodeVideo: 'Add motion', nodeMusic: 'Set the mood', canvasCaption: 'Workflow concept preview · One idea, many expressions',
    scenesEyebrow: '03 / MADE FOR YOUR IDEAS', scenesTitle: 'Made for what you make next.',
    scenes: [
      { n: '01', name: 'Brand & visual design', desc: 'Develop a brand direction, explore key visuals and extend your work into posters and product imagery.', tags: 'CHAT / IMAGE / 3D', link: '/image', icon: 'image' },
      { n: '02', name: 'Video & content', desc: 'Refine your concept, create images and motion, then give your story a voice.', tags: 'IMAGE / VIDEO / AUDIO', link: '/video', icon: 'video' },
      { n: '03', name: 'Music & expression', desc: 'Start with a lyric or a feeling. Create songs, soundtracks and narration.', tags: 'CHAT / MUSIC / AUDIO', link: '/music', icon: 'music' },
    ],
    workspaceEyebrow: '04 / YOUR CREATIVE HOME', workspaceTitle: 'A home for everything you create.', workspaceIntro: 'Keep your ideas close and your creative momentum going.',
    workspace: [
      { icon: 'projects', title: 'Projects & assets', text: 'Organize canvas projects, reuse your assets and pick up where you left off.', link: '/projects', action: 'View projects' },
      { icon: 'explore', title: 'Explore & templates', text: 'Browse public work and canvas templates to find a new place to start.', link: '/explore', action: 'Find inspiration' },
      { icon: 'account', title: 'Account settings', text: 'Update your avatar and nickname and see which models you can use.', link: '/user-center', action: 'Manage account' },
      { icon: 'gift', title: 'Invites & rewards', text: 'Invite friends, track referrals and discover check-in and commission benefits.', link: '/share', action: 'Explore referrals' },
    ],
    openTitle: 'Open creativity. Open foundations.', openText: 'OpenFlower permits internal use and modification under OF-NC-SA-1.0. External distribution and network services must provide complete corresponding source under the same license. Commercialization is prohibited.',
    sourceLink: 'View source on GitHub',
    openTags: ['Non-commercial', 'Internal use allowed', 'Public source required'],
    faqTitle: 'A few things before you begin.',
    faqs: [
      ['Do I have to start with the canvas?', 'No. Head straight to the chat, image, video, music, audio or 3D studio. Move to projects and canvas when you want to organize assets or connect your creative steps.'],
      ['What can I do on the canvas?', 'Organize text, images, video and music in one space. Connect steps with nodes and use saved projects, reusable assets, templates and collaboration.'],
      ['Where can I find available models?', 'Open Model settings from your profile menu to see available models. Each studio lists the models and settings it supports.'],
      ['Can I host OpenFlower myself?', 'Yes, for internal use and modification. External distribution or free network services require complete corresponding source under OF-NC-SA-1.0. This license does not authorize paid hosting, software sales or other commercialization.'],
    ],
    finalTitle: 'Create your next piece of the picture.', finalIntro: 'Turn that “what if” into something you can see, hear and share.', footer: 'One space. Endless possibilities.', footerLinks: ['Creative studio', 'Canvas projects', 'Account settings'],
  }),
};

export function resolveHomeLanguage(language = 'zh-CN') {
  return language.startsWith('zh') ? 'zh-CN' : 'en-US';
}

export function resolveSiteName(name = '') {
  return name?.trim() || DEFAULT_SITE_NAME;
}

export function getHomeCopy(language = 'zh-CN', siteName = '') {
  return homeTemplates[resolveHomeLanguage(language)](resolveSiteName(siteName));
}

// Default copy is also consumed directly by the standalone landing page.
export const homeCopy = {
  'zh-CN': getHomeCopy('zh-CN'),
  'en-US': getHomeCopy('en-US'),
};
