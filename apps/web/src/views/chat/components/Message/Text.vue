<script lang="ts" setup>
import { computed, ref, h, watch } from "vue";
import MarkdownIt from "markdown-it";
import mdKatex from "@traptitech/markdown-it-katex";
import { externalLinks } from '@/utils/markdown'
import hljs from "highlight.js";
import { SvgIcon } from "@/components/common";

import { useIsDark } from "@/hooks/useIsDark";
import { t } from "@/locales";
import { NImage } from "naive-ui";
const isDark = useIsDark();
interface Props {
  inversion?: boolean;
  error?: boolean;
  text?: string;
  loading?: boolean;
  asRawText?: boolean;
  dateTime?: string;
  isColumn?: boolean;
  info: Tp.Chat;
  reasoningContent?: string;
}
interface Emit {
  (ev: "regenerate"): void;
  (ev: "delete"): void;
  (ev: "copy"): void;
}

const props = defineProps<Props>();
// console.log('props', props.info)

const isHover = ref(false)
const isShowText = ref(props.asRawText);

const emit = defineEmits<Emit>();


const textRef = ref<HTMLElement>();
const isShowHtmlBtn = ref(false);

const mdi = new MarkdownIt({
  linkify: true,
  highlight(code, language) {
    const validLang = !!(language && hljs.getLanguage(language));
    if (validLang) {
      const lang = language ?? "";
      if (lang == "html") {
        isShowHtmlBtn.value = true;
      }
      return highlightBlock(
        hljs.highlight(code, { language: lang }).value,
        lang
      );
    }
    return highlightBlock(hljs.highlightAuto(code).value, "");
  },
});

mdi.use(externalLinks)
mdi.use(mdKatex, {
  blockClass: "katexmath-block primaryRadius p-[10px] rounded-md",
  errorColor: " #cc0000",
});

// 自定义插件添加过滤器
mdi.use((md) => {
  md.core.ruler.push("code_filter", (state) => {
    state.tokens.forEach((token) => {
      if (token.type === "fence" && token.tag === "code") {
        const code = token.content.trim();
        // 在这里处理代码块内容
        switch (token.info) {
          case "html":
            renderState.html = code;
            break;
          case "css":
            renderState.css = code;
            break;
          case "javascript":
            renderState.js = code;
            break;
        }
        console.log("renderState", renderState);
      }
    });
  });
});

const wrapClass = computed(() => {
  return [
    "text-wrap",
    "min-w-[20px]",
    props.inversion ? "" : "",
    props.inversion ? "text-[#333] dark:text-[#fff]" : "text-[#000] dark:text-[#fff]",
    props.inversion ? "message-request" : "message-reply",
    { "text-red-500": props.error },
  ];
});

const imgMap = ["png", "jpg", "jpeg", "gif", "bmp", "webp"];

const text = computed(() => {
  const value = props.text ?? "";
  if (!props.asRawText) return mdi.render(value);

  return value;
});

function highlightBlock(str: string, lang?: string) {
  return `<pre class="code-block-wrapper"><div class="code-block-header"><span class="code-block-header__lang">${lang}</span><span class="code-block-header__copy">${t(
    "chat.copyCode"
  )}</span></div><code class="hljs code-block-body ${lang}">${str}</code></pre>`;
}
function handleRegenerate() {
  emit("regenerate");
}

function handleCopy() {
  emit("copy");
}

function handleDelete() {
  emit("delete");
}

defineExpose({
  textRef,
  // 复制
  handleCopy,
  // 删除
  handleDelete,
  //重新回答
  handleRegenerate,
});
const isHashFile = ref(false);

function normalizeUrl(raw: string) {
  return raw.replace(/\\/g, "").replace(/"/g, "");
}

function getUrlType(url: string) {
  if (!url) return "";
  if (url.startsWith("data:image/")) return "image";
  if (url.startsWith("data:audio/")) return "audio";
  if (url.startsWith("data:video/")) return "video";
  if (url.startsWith("data:application/pdf")) return "pdf";
  const clean = url.split("?")[0].split("#")[0];
  const ext = clean.split(".").pop()?.toLowerCase() || "";
  if (imgMap.includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (["mp3", "wav", "m4a", "aac", "flac", "ogg", "opus"].includes(ext)) return "audio";
  if (["mp4", "webm", "mov", "avi", "mkv"].includes(ext)) return "video";
  return ext ? "file" : "";
}

function renderAttachment(url: string) {
  const type = getUrlType(url);
  if (type === "image") {
    return h(NImage, { src: url, width: 200 });
  }
  if (type === "video") {
    return h("video", {
      src: url,
      controls: true,
      class: "max-w-[260px] rounded border border-gray-200 dark:border-gray-700",
    });
  }
  if (type === "audio") {
    return h("audio", {
      src: url,
      controls: true,
      class: "max-w-[260px]",
    });
  }
  if (type === "pdf") {
    const canOpen = url.startsWith("http") || url.startsWith("data:");
    return h(
      "div",
      { class: "flex items-center gap-2" },
      [
        h(SvgIcon, {
          class: "text-[#b4bbc4] text-[22px]",
          icon: "mdi:file-pdf-box",
        }),
        h(
          "span",
          {
            class: "text-xs text-gray-500 hover:underline cursor-pointer",
            onClick: () => {
              if (canOpen) window.open(url);
            },
          },
          { default: () => "PDF" }
        ),
      ]
    );
  }
  const canOpen = url.startsWith("http") || url.startsWith("data:");
  return h(
    "div",
    { class: "flex items-center gap-2" },
    [
      h(SvgIcon, {
        class: "text-[#b4bbc4] text-[22px]",
        icon: "mdi:file",
      }),
      h(
        "span",
        {
          class: "text-xs text-gray-500 hover:underline cursor-pointer",
          onClick: () => {
            if (canOpen) window.open(url);
          },
        },
        { default: () => "附件" }
      ),
    ]
  );
}

const renderText = () => {
  const value = props.text ?? "";
  // 判断是否包含url 如果有则提取url
  const urlReg = /\w+:\/\/[^\s]+/g;
  const urlList = (value.match(urlReg) || []).map(normalizeUrl);
  const fileContent = props.info.fileContent;
  const attachmentUrls = Array.isArray(fileContent)
    ? fileContent
    : fileContent
    ? [fileContent]
    : [];
  const attachments = Array.from(new Set([...attachmentUrls, ...urlList]));

  isHashFile.value = attachments.length > 0;
  const text = value.replaceAll(urlReg, "");

  const ele = h(
    "div",
    { class: "flex flex-col gap-[5px]" },
    {
      default: () => [
        ...attachments.map((url) => renderAttachment(normalizeUrl(url))),
        h("span", null, { default: () => text }),
      ],
    }
  );
  return ele;
};
onMounted(() => {});

const show = ref(false);
const infoReasoning = computed(() => props.info.reasoningContent || props.reasoningContent || '');
const reasoningHtml = computed(() => mdi.render(infoReasoning.value));
const showReasoning = ref(Boolean(props.loading));
const reasoningLabel = computed(() => {
  const model = String((props.info.requestOptions as any)?.options?.model || '').toLowerCase();
  if (/claude|anthropic/.test(model)) return '扩展思考';
  if (/gemini/.test(model)) return '思考过程';
  return '推理过程';
});
watch(() => props.loading, (loading) => {
  if (loading) showReasoning.value = true;
  else if (infoReasoning.value) showReasoning.value = false;
});
const renderState = reactive({
  html: "",
  css: "",
  js: "",
});
</script>

<template>
  <div :class="[wrapClass, inversion ? 'user-message-card' : 'w-full']" class="chat-message-card relative group" @mouseenter="isHover = true" @mouseleave="isHover = false">
    <WishPriviewHtml :renderState="renderState" v-model:show="show" />
    <div ref="textRef" :class="['leading-relaxed', inversion ? 'user-message-content' : 'break-words']">
      <div class="flex flex-col items-start">
        <div class="w-full">
          <!-- 机器人发的信息 -->
          <div
            v-if="!isShowText"
            class="flex flex-col"
            :class="[`${isDark ? 'bg-transparent' : 'bg-transparent'}`]"
          >
            <!-- 思考过程 -->
            <div
              v-if="infoReasoning && !inversion"
              class="w-full mb-3 rounded-xl border border-[#edcf8333] bg-[#edcf830d] overflow-hidden"
            >
              <button type="button" class="w-full flex items-center justify-between px-3 py-2 text-[#edcf83]" @click="showReasoning = !showReasoning">
                <span class="flex items-center text-sm font-medium">
                <SvgIcon icon="mingcute:thought-line" class="mr-2" />
                {{ reasoningLabel }}
                </span>
                <span class="flex items-center gap-2 text-xs text-gray-400">
                  {{ loading ? '生成中' : (showReasoning ? '收起' : '展开') }}
                  <SvgIcon :icon="showReasoning ? 'mingcute:up-line' : 'mingcute:down-line'" />
                </span>
              </button>
              <div
                v-if="showReasoning"
                class="text-sm text-gray-700 dark:text-gray-300 markdown-body"
                v-safe-html="reasoningHtml"
              />
              <div v-if="showReasoning" class="px-3 pb-3" />
            </div>
            <!-- 最终回答 -->
            <div
              class="w-full markdown-body py-2"
              :class="[
                {
                  'markdown-body-generate': loading,
                },
              ]"
              v-safe-html="text"
            />
            <div class="p-4" v-if="isShowHtmlBtn">
              <n-button @click="show = true" type="primary">预览代码</n-button>
            </div>
          </div>
          <!-- 机器人发的信息 -->
          <div
            v-if="isShowText && !isHashFile && !asRawText"
            class="myText w-full whitespace-pre-wrap p-2 primaryRadius"
            v-safe-html="text"
            :class="[{}, `${isDark ? '' : '!bg-[--buttonTeritaryColor]'}`]"
          ></div>
          <!-- 自己发送的信息 -->
          <div
            v-if="inversion && asRawText"
            class="max-w-full break-words"
          >
            <renderText />
          </div>
          <!-- <span v-if="loading" class="dark:text-white w-[4px] h-[20px] block animate-blink" /> -->
        </div>

        <!-- Toolbar -->
        <div
            v-if="!inversion"
            class="chat-message-actions w-full flex justify-start gap-1 transition-opacity duration-200"
        >
             <div class="flex items-center gap-1 cursor-pointer text-gray-400 hover:text-primary transition-colors" @click="handleCopy" title="复制">
                <SvgIcon icon="ri:file-copy-2-line" />
                <span class="text-xs">复制</span>
             </div>
        </div>

        <div class="mt-1 w-full">
        </div>
        <!-- <div
					v-if="!inversion && isMobile && info"
					class="flex py-2 items-center gap-1 text-[--primaryColor] cursor-pointer">
					<SvgIcon
						icon="mingcute:box-3-line"
						class="text-[18px]" />
					{{ info.requestOptions.options.model }}
				</div> -->
      </div>
    </div>
  </div>
</template>

<style lang="less">
@import url(./style.less);
</style>
