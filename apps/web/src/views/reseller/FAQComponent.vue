<template>
  <div class="faq-component min-h-screen bg-gradient-to-b pt-10 from-gray-800 to-gray-900 text-white py-4">
    <div class="max-w-5xl mx-auto px-4">
      <h1 class="text-center text-2xl font-bold mb-8">经常问的问题</h1>
      <div class="space-y-2">
        <div v-for="(faq, index) in faqs" :key="index" class="bg-gray-800 p-6 rounded-lg shadow-lg">
          <div @click="toggleFaq(index)" class="flex items-center justify-between cursor-pointer">
            <h2 class=" font-bold">{{ index + 1 }}. {{ faq.question }}</h2>
            <span :class="{ 'transform rotate-90': activeIndex === index }" class="transition-transform">▶</span>
          </div>
          <p v-if="activeIndex === index" class="text-gray-300 mt-2">{{ faq.answer }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  methods: {
    toggleFaq(index) {
      this.activeIndex = this.activeIndex === index ? null : index;
    }
  },
  name: 'FAQComponent',
  data() {
    return {
      activeIndex: null,
      faqs: [
        {
          question: '1、如何成为代理？',
          answer: '进入代理订购页面，选择对应的代理会员资格进行开通，成功开通后您将收到代理登录入口网址。OEM贴牌代理和私有化部署请先咨询客服。'
        },
        {
          question: '代理资格会被取消吗？',
          answer: '有损害平台或者其他代理利益的行为，将被取消代理资格。'
        },
        {
          question: '如何获取代理的邀请码、推广链接、推广图片？',
          answer: '个人中心 -> 我的推广链接，这里面有每个用户专属的邀请码、邀请链接，以及各种不同的邀请推广文案和推广图片，用户可以选择自己想要的内容去分享给好友。'
        },
        {
          question: '会员卡密是什么？如何获取自己的卡密？',
          answer: '每个代理商可以⽣成⾃⼰的专属卡密，卡密类型分为：1⽇体验卡卡密、3⽇体验卡卡密、7⽇体验卡卡密、体验会员⽉卡卡密、⾼级会员⽉卡卡密、季度会员月卡卡密、⾼级会员年卡卡密、终身会员卡密、积分补充包卡密。每⼀种卡密对应了不同的会员权限，会员权限和系统的会员权限保持⼀致的；代理商需要售卖卡密需和客服进⾏沟通，需要先预先将卡密⽣成；同时可以在代理后台查看卡密使用情况，包括激活时间、激活用户，以及取消卡密绑定等。'
        },
        {
          question: '如何通过电商平台销售卡密？',
          answer: '电商平台利⽤虚拟卡密的销售模式，通过自动发货，可以更方便快捷的售卖卡密，玩家收到卡密后，在平台进行卡密激活，获得的会员资格是一样的。'
        },
        {
          question: '我想要更多的快图可以吗？',
          answer: '除了您的常规订阅外，您还可以选择订购充值积分，积分可以用来在快速模式下绘画，充值积分包没有过期时间，直到您使用完。'
        },
        {
          question: '自媒体文章如何推广自己的邀请链接？',
          answer: '⾃媒体、公众号⽂章中插⼊代理商独有的邀请链接、邀请图⽚；⽤户看到⽂章后，点击链接或者扫描⼆维码，注册使用即可绑定关系并形成转化。转化率最高效的是知乎问答平台。'
        },
        {
          question: '如何在社群、朋友圈、APP、网站中推广自己的邀请链接和图片？',
          answer: '代理商可以在社群、朋友圈，以及⾃⼰的网站或者APP中接⼊代理商独有的邀请链接（OEM贴牌可以有自己的顶级域名）；⾃⼰的私域流量通过这种渠道进⼊都可以直接绑定代理关系；'
        },
        {
          question: '如何通过直播平台带货，售卖课程同时绑定销售自己的卡密？',
          answer: 'AI培训博主可以在抖⾳、视频号等各种直播平台卖课，卖课程的同时绑定销售卡密，玩家通过代理商的链接进行注册，并激活卡密后，绑定代理关系；'
        },
        {
          question: '返利什么时候结算，什么时候提现？',
          answer: '每周五晚上0点⾃动结算上⼀周的代理返现，代理商在代理后台将看到结算单，确认并申请提现，财务将审核，并在下个结算日前（一周内）统⼀付款到代理商提现银⾏账户；'
        }
      ]
    };
  }
};
</script>

<style scoped>
html {
  scroll-behavior: smooth;
}
</style>
