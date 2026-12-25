import { ss } from "@/utils/storage";
import { isKmTokenForUser } from "./loginSource";

const LOCAL_NAME = "SECRET_TOKEN";

export function getToken() {
	return ss.get(LOCAL_NAME);
}

// KM assigns a separate local user ID to each organization. Keep the current
// profile and canvas only when another tab signed in as that same identity.
export function syncRequestToken(auth: Pick<AuthState, 'token' | 'userInfo'>) {
	if (auth.token && auth.userInfo?.km && auth.userInfo.id) {
		const stored = getToken()
		if (stored !== auth.token && isKmTokenForUser(stored, auth.userInfo.id))
			auth.token = stored
	}
	return auth.token
}

export function setToken(token: string) {
	return ss.set(LOCAL_NAME, token);
}

export function removeToken() {
	return ss.remove(LOCAL_NAME);
}

export interface UserBalance {
	usesLeft?: number;
	paintCount?: number;
	balance?: number;
	useTokens?: number;
	isMember: boolean;
	model3Count: number;
	model4Count: number;
	drawMjCount: number;
	packageId?: number;
	memberModel3Count: number;
	memberModel4Count: number;
	memberDrawMjCount: number;
	useModel3Count: number;
	useModel4Count: number;
	useModel3Token: number;
	useModel4Token: number;
	useDrawMjToken: number;
	sumModel3Count: number;
	sumModel4Count: number;
	sumDrawMjCount: number;
	expirationTime: Date;
}

export interface GlobalConfig extends Tp.mjDrawConfig {
	kmLogin?: { enabled: boolean; dingtalk: boolean; register: string; reset: string };
	payStripeStatus?: number | string;
	payMpayStatus?: number | string;
	payMpayChannel?: string;
}
export interface AuthState {
	token: string | undefined;
	loginDialog: boolean;
	globalConfigLoading: boolean;
	loadInit: boolean;
	userInfo: Partial<UserInfo>;
	userBalance: Partial<UserBalance>;
	globalConfig: GlobalConfig;
}

export interface UserInfo {
  km?: {
    userId: string; accountId: string; displayName: string; email: string; mobile: string;
    corpId: string; corpName: string; unavailable: boolean;
    hasModelPreferences?: boolean;
    models: { id: string; name: string; type: string; systemCode: string }[];
  };
	username: string;
	email: string;
	role: string;
	id: number;
	avatar?: string;
	sign?: string;
	inviteCode: string;
	canUseWechatJsapiPay?: boolean;
	consecutiveDays: number;
	phone: number | null
	status: number;
	pwdIsNull: boolean;
}
