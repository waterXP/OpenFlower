import { ss } from "@/utils/storage";

const LOCAL_NAME = "userStorage";

export interface UserInfo {
	avatar: string;
	name: string;
}

interface UserState {
	userInfo: UserInfo;
}

export interface OrderInfo {
	pkgInfo: {
		id: number;
		des: string;
		name: string;
		price: string;
		model3Count: number;
		model4Count: number;
		drawMjCount: number;
		coverImg: string;
		days: number;
	};
}

export interface GlobalState {
	payDialog: boolean;
	payModalShow: boolean;
	goodsDialog: boolean;
	fingerprint: number;
	noticeDialog: boolean;
	signInDialog: boolean;
	modelDialog: boolean;
	activityDialog: boolean;
	isChatIn: boolean;
	orderInfo: Partial<OrderInfo>;
	model: number;
	clipboardText: string;
}

export function defaultSetting(): UserState {
	return {
		userInfo: {
			avatar: "/user-avatar.svg",
			name: "未登录",
		},
	};
}

export function getLocalState(): UserState {
	const localSetting: UserState | undefined = ss.get(LOCAL_NAME);
	return { ...defaultSetting(), ...localSetting };
}

export function setLocalState(setting: UserState): void {
	ss.set(LOCAL_NAME, setting);
}
