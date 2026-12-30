import { resolveSiteName } from "@openflower/ui/home"
import { defineStore } from "pinia"
import { useChatStore } from "../chat"

import type { AuthState, GlobalConfig, UserBalance, UserInfo } from "./helper"
import { getToken, removeToken, setToken } from "./helper"
import { isAuthorizedLoginToken, isEmbeddedAuthorizedLoginToken } from "./loginSource"
import { store } from "@/store"
import { fetchGetInfo } from "@/api"
import { fetchQueryConfigAPI } from "@/api/config"
import { fetchGetBalanceQueryAPI } from "@/api/balance"
import { useToRefsAppStore, useAppStore } from "@/store/wishAppStore"

export const useAuthStore = defineStore("auth-store", {
  state: (): AuthState => ({
    token: getToken(),
    loginDialog: false,
    globalConfigLoading: true,
    userInfo: {},
    userBalance: {},
    globalConfig: {} as GlobalConfig,
    loadInit: false,
  }),

  getters: {
    isLogin: (state: AuthState) => !!state.token,
    isAuthorizedLogin: (state: AuthState) => isAuthorizedLoginToken(state.token),
    isEmbeddedAuthorizedLogin: (state: AuthState) => isEmbeddedAuthorizedLoginToken(state.token),
    siteName(state) {
      return resolveSiteName(state.globalConfig.siteName)
    },
  },

  actions: {
    async getUserInfo(timeout?: number) {
      try {
        if (!this.loadInit) await this.getglobalConfig()

        const token = this.token
        const res = await fetchGetInfo<{ userInfo: UserInfo; userBalance: UserBalance }>(timeout)
        if (!res || token !== this.token) return
        const { data } = res
        const { userInfo, userBalance } = data
        this.userInfo = { ...userInfo }
        this.userBalance = { ...userBalance }
        return Promise.resolve(data)
      } catch (error) {
        return Promise.reject(error)
      }
    },

    updateUserBanance(userBalance: UserBalance) {
      this.userBalance = userBalance
    },

    async getUserBalance() {
      if (this.userInfo.km) return
      const res = await fetchGetBalanceQueryAPI<UserBalance>()
      const { success, data } = res
      if (success) this.userBalance = data
    },

    async getglobalConfig(domain = "") {
      if (this.globalConfig["siteName"]) return
      const res = await fetchQueryConfigAPI<Tp.mjDrawConfig>({ domain })
      const globalConfg = res.data
      if (!globalConfg || typeof globalConfg !== "object" || Array.isArray(globalConfg))
        throw new Error("站点配置无效")
      this.globalConfig = globalConfg
      this.globalConfigLoading = false
      this.loadInit = true
      try {
        const { globalThemeConfig } = useToRefsAppStore()
        const appStore = useAppStore()

        // 设置全局主题配置
        globalThemeConfig.value.primaryColor = globalConfg.primaryColor
        globalThemeConfig.value.primaryDarkColor = globalConfg.primaryDarkColor
        globalThemeConfig.value.primarySecondColor =
          globalConfg.primarySecondColor
        globalThemeConfig.value.primaryHoverColor =
          globalConfg.primaryHoverColor
        globalThemeConfig.value.primaryPressedColor =
          globalConfg.primaryPressedColor
        globalThemeConfig.value.primarySupplColor =
          globalConfg.primarySupplColor
        globalThemeConfig.value.globalBoxRadius = globalConfg.globalBoxRadius
        globalThemeConfig.value.globalCustomCss = globalConfg.globalCustomCss
        appStore.addStyle(globalThemeConfig.value.globalCustomCss)
      } catch (error) {
        console.warn("[theme] addStyle failed", error)
      }
    },

    setToken(token: string) {
      if (this.token !== token) { this.userInfo = {}; this.userBalance = {} }
      this.token = token
      setToken(token)
    },

    removeToken() {
      // Another tab may already have signed in and replaced the shared token.
      if (getToken() === this.token) removeToken()
      this.userInfo = {}
      this.userBalance = {}
      this.token = undefined
    },

    setLoginDialog(bool: boolean) {
      // router.push('/login')
      this.loginDialog = bool
    },

    logOut() {
      if (this.userInfo.km && this.token) {
        const base = (import.meta.env.VITE_GLOB_API_URL || "/api").replace(/\/$/, "")
        void fetch(base + "/auth/km/logout", {
          method: "POST", keepalive: true, redirect: "error",
          headers: { Authorization: "Bearer " + this.token },
        }).catch(() => undefined)
      }
      this.token = undefined
      removeToken()
      this.userInfo = {}
      this.userBalance = {}
      window.$message && window.$message.success("登出账户成功！")
      const chatStore = useChatStore()
      chatStore.clearChat()
    },

    updatePasswordSuccess() {
      this.token = undefined
      removeToken()
      this.userInfo = {}
      this.userBalance = {}
      this.logOut()
    },

    /**
     * @description:根据类型返回对应的配置
     */
    getPriceTypeName(type: string = "mjDraw") {
      switch (type as "mjDraw" | "model3" | "model4") {
        case "model4": {
          return this.globalConfig.model4Name
        }
        case "model3": {
          return this.globalConfig.model3Name
        }
        case "mjDraw":
        default: {
          return this.globalConfig.mjDrawName
        }
      }
    },
    getGlobalPriceTypeName(key: keyof GlobalConfig) {
      const type = this.globalConfig[key] as "mjDraw" | "model3" | "model4"
      return this.getPriceTypeName(type)
    },
  },
})

export function useAuthStoreWithout() {
  return useAuthStore(store)
}
