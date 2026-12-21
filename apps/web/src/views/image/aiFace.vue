<script setup lang="ts">
import { drawReImg } from "@/api"
import WishGetBase64Imgs from "@/components/common/WishGetBase64Imgs.vue"
import { useMessage } from "naive-ui"
import drawBtns from "./components/drawBtns.vue"
import HotToast from "./components/HotToast.vue"
defineProps<{
  mjDrawConfig: Tp.mjDrawConfig
}>()
const ms = useMessage()
const $emit = defineEmits(["drawCreate"])
const youbase64Img = ref<string[]>([])
const barterbase64Img = ref<string[]>([])
const createImg = async (type: Tp.speedType) => {
  if (youbase64Img.value.length == 0 || barterbase64Img.value.length == 0)
    return ms.warning("两张照片缺一不可!")
  const data = {
    type,
    sourceBase64: youbase64Img.value[0],
    targetBase64: barterbase64Img.value[0],
    operation: "swap",
    model: "MJ",
  }
  const resp = await drawReImg(data)
  console.log("aiBlend.vue createImg resp:", resp)
  $emit("drawCreate", data)
  ms.success("操作成功!")
}
</script>
<template>
  <div class="flex flex-col space-y-[15px]">
    <HotToast :msg="mjDrawConfig.aiFaceNoticeInfo" />
    <div class="flex justify-around items-center">
      <div>
        <WishGetBase64Imgs msg="你的照片" v-model:base64-list="youbase64Img" />
      </div>
      <div>+</div>
      <div>
        <WishGetBase64Imgs
          msg="换脸照片"
          v-model:base64-list="barterbase64Img"
        />
      </div>
    </div>
    <drawBtns
      relax-name="常规换脸"
      fast-name="快速换脸"
      @create-img="createImg"
    />
    <ul class="text-[12px] text-[#7B7D80] flex flex-col gap-1">
      <div class="text-[black] dark:text-[white] font-bold text-[14px]">
        使用说明：
      </div>
      <li>- 请注意图片都须包含人脸、否则可能出图异常</li>
      <li>- 你的头像：建议用一寸个人照效果更佳</li>
      <li>- 明星图：也可以通过mj绘制出来之后使用</li>
      <li>- 单张图片大小不可大于5M</li>
    </ul>
  </div>
</template>
