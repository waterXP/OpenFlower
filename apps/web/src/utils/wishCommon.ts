import { SvgIcon } from "@/components/common"
import axios from "axios"
import { useBasicLayout } from "@/hooks/useBasicLayout"
import { resolveLobeIconUrl } from '@/utils/lobeIcon'

// 通过图片链接获取图片的base64编码
export const getUrlImgBase64 = (url: string) => {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("get", url, true)
    xhr.responseType = "blob"
    xhr.onload = function () {
      if (this.status == 200) {
        const blob = this.response
        const fileReader = new FileReader()
        fileReader.onload = function (e) {
          resolve(e.target?.result)
        }
        fileReader.readAsDataURL(blob)
      }
    }
    xhr.send()
  })
}

// 封装延时函数
export const createDoubleFn = (fn: Function, second: number) => {
  let timer: null | NodeJS.Timeout = null
  return function () {
    timer && clearTimeout(timer)
    timer = setTimeout(() => {
      fn()
    }, second * 1000)
  }
}

// 下载文件
export const downloadFile = (url?: string, name?: string) => {
  return new Promise((resolve) => {
    if (!url) return resolve(false)
    // 获取文件名后缀
    const suffix = url.split(".").pop()
    // axios 封装下载
    axios({
      url,
      method: "get",
      responseType: "blob",
    }).then((res) => {
      const link = document.createElement("a")
      const blob = new Blob([res.data])
      link.href = window.URL.createObjectURL(blob)
      link.download = name + "." + suffix
      link.click()
      resolve(true)
    })
  })
}
/**
 * @description:精简下载文件方法
 */
export const downloadFileSimple = (url: string) => {
  // 如果是苹果手机则当前网站打开
  if (/(iPhone|iPad|iPod|iOS)/i.test(navigator.userAgent)) {
    window.location.href = url
  } else {
    // 如果是安卓手机则新窗口打开
    // downloadFile(url)
    window.open(url)
  }
}

/**
 * @description:秒数转分秒
 * @param {number} second
 * @returns {string}
 */
export const secondToMin = (second: number) => {
  const min = Math.floor(second / 60)
  const sec = Math.floor(second % 60)
  return `${min < 10 ? "0" + min : min}:${sec < 10 ? "0" + sec : sec}`
}

// 延时sleep
export const sleep = (second: number) => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(true)
    }, second * 1000)
  })
}

// 去除字符串中的图片链接 兼容http https
export const removeImgUrl = (str: string) => {
  return str && str.replaceAll(/http:\/\/[^\s]+|https:\/\/[^\s]+/g, "")
}

// 去除字符串中的 --sref --cref --后面跟字母的空格截断
export const removeSrefCref = (str: string) => {
  return str && str.replaceAll("--cref", "")
}

// 整理模型数据 获取全部
export const clearUpAllModeData = (
  data: any,
  hideCate = false
): Tp.ModelLabelInfo[] => {
  return clearUpAllModeDataCate(data, hideCate).allModel
}
// 整理模型 返回分类和模型
export const clearUpAllModeDataCate = (
  data: any,
  hideCate = false
): {
  allCate: Tp.ModelCategory[]
  allModel: Tp.ModelLabelInfo[]
} => {
  if (!data) return { allCate: [], allModel: [] }
  const { modelTypeList, modelMaps, modelCategory } = data
  const arr: Tp.ModelLabelInfo[] = []
  const categoryIds = new Set<number>(modelCategory.map((category: Tp.ModelCategory) => Number(category.id)))
  // 所有模型
  const modlesArr: any[] = []
  if (modelTypeList && modelTypeList.length != 0) {
    for (const item of modelTypeList) {
      const { val } = item
      const childs = modelMaps[val]
      for (const child of childs) {
        modlesArr.push({
          ...child,
          parentInfo: item,
        })
      }
    }
  }
  // 过滤掉不在分类里的模型
  const uncategorizedModels = modlesArr.filter(
    (item: any) => !categoryIds.has(Number(item.category_id))
  )
  for (const category of modelCategory) {
    const categoryModels = modlesArr.filter((item: any) => Number(item.category_id) === Number(category.id))
    if (!categoryModels.length) continue
    const cateInfo = {
      name: category.name,
      icon: category.icon,
      disabled: true,
    }
    if (!hideCate) arr.push(cateInfo)
    for (const item of categoryModels) {
      arr.push({
        label: item.model,
        value: item.model,
        parentInfo: item.parentInfo,
        childInfo: item,
        cateInfo,
      })
    }
  }
  for (const item of uncategorizedModels) {
    arr.push({
      label: item.model,
      value: item.model,

      parentInfo: item.parentInfo,
      childInfo: item,
    })
  }
  return {
    allCate: modelCategory,
    allModel: arr,
  }
}
// 模型渲染label
export const renderModeLabel = (info: any) => {
  const { childInfo, label, name, icon } = info
  if (label) {
    const { modelName, isMultimodal, icon, maxModelTokens, billingSource } = childInfo
    return h(
      "div",
      {
        class: "flex cursor-pointer items-center h-[40px] px-[5px]  ",
        style: "width:100%",
      },
      {
        default: () => [
          h(
            "div",
            {
              class: "flex items-center justify-between text-[12px] gap-[5px] ",
              style: "width:100%",
            },
            [
              h(
                "div",
                {
                  class:
                    "flex items-center justify-between text-[12px] gap-[5px] ",
                },
                [
                  h(
                    "div",
                    { class: "flex item-center gap-[5px] justify-center" },
                    [
                      resolveLobeIconUrl(icon || info.cateInfo?.icon) &&
                        h("img", {
                          src: resolveLobeIconUrl(icon || info.cateInfo?.icon),
                          class: "w-[20px] h-[20px] rounded-[50%]",
                        }),
                      h(
                        "span",
                        { class: "mr-2 flex item-center pt-[3px]" },
                        modelName
                      ),
                    ]
                  ),
                ]
              ),
              h(
                "div",
                {
                  class:
                    "flex items-center justify-between text-[12px] gap-[5px] ",
                },
                [
                  h(
                    "div",
                    {
                      class:
                        "flex items-center gap-[5px] bg-[#FFEFF4] primaryRadius px-[1px] py-[1px] text-[black]  border",
                    },
                    [
                      isMultimodal &&
                        h(SvgIcon, {
                          icon: "heroicons:photo-16-solid",
                          class: "pb-[2px] text-[18px] ",
                        }),
                    ]
                  ),
                  h(
                    "div",
                    {
                      class:
                        "flex items-center justify-center bg-[#FFEFF4] text-[black] primaryRadius border py-[1px] pt-[2px]",
                    },
                    [
                      h(
                        "span",
                        { class: "mx-1 flex item-center pt-[3px]" },
                        maxModelTokens / 1024 + "k"
                      ),
                    ]
                  ),
                  billingSource === "user_custom_api" && h(
                    "span",
                    { class: "bg-[#FFEFF4] primaryRadius px-[5px] py-[1px] text-xs text-black border" },
                    "自定义 API"
                  ),
                ]
              ),
            ]
          ),
        ],
      }
    )
  } else {
    return h(
      "div",
      {
        class: "flex items-center gap-[5px] font-bold py-2",
      },
      {
        default: () => [
          resolveLobeIconUrl(icon) && h("img", {
            src: resolveLobeIconUrl(icon),
            class: "w-[20px] h-[20px] rounded-[50%]",
          }),
          h("span", { class: "mr-2 pt-[4px]" }, name),
        ],
      }
    )
  }
}

// 随机数
export const getRadomNumber = (min: number, max: number, getN: number = 1) => {
  const arr: number[] = []
  for (let i = 0; i < getN; i++) {
    const n = Math.floor(Math.random() * (max - min + 1) + min)
    if (arr.includes(n)) {
      i--
    } else {
      arr.push(n)
    }
  }
  return getN == 1 ? arr[0] : arr
}

// 处理获取的路由数据
export const handleRouterData = (menuLista: Tp.MenuItem[]) => {
  const { isMobile } = useBasicLayout()
  if (!isMobile.value) {
    const otherMenus: Tp.MenuItem[] = menuLista.filter((item) => item.isToolbox)
    menuLista = menuLista.filter((item) => !item.isToolbox)
    return {
      masterList: menuLista,
      otherMenus,
    }
  } else {
    const otherMenus: Tp.MenuItem[] = []
    const myMenu = menuLista.find((item) => item.menuTipText === "我的")
    const discoverMenu = menuLista.find(
      (item) =>
        item.menuTipText === "发现" || item.menuPath.includes("discover")
    )
    // 然后删除这两个页面
    if (myMenu) {
      menuLista = menuLista.filter((item) => item.id !== myMenu.id)
    }
    if (discoverMenu) {
      menuLista = menuLista.filter((item) => item.id !== discoverMenu.id)
    }
    // 判断长度是否等于或小于4 如果小于四则保持不动 如果大于四 则把其余的归类到新数组 然后给发现页面传递 由发现页面渲染
    // 如果是手机则只保留四个 如果是pc则保留六个
    const sliceNum = isMobile.value ? 4 : 8
    if (menuLista.length > sliceNum) {
      if (discoverMenu || myMenu) {
        menuLista.slice(sliceNum).forEach((item) => {
          otherMenus.push(item)
        })
        menuLista = menuLista.slice(0, sliceNum)
      }
      discoverMenu && menuLista.push(discoverMenu)
      myMenu && menuLista.push(myMenu)
    }
    return {
      masterList: menuLista,
      otherMenus,
    }
  }
}
