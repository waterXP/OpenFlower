import post, { get } from '@/utils/request'

export default class aiMusicApi {
	// 搜索
	static sunoSearch(data: Tp.CreateMusicParams) {
		return get({
			url: '/suno/sunoSearch',
			data,
		})
	}

	// 搜索列表
	static sonoByCategory(data: Tp.MusicGalleryParams) {
		return get<Tp.MusicInfoListRsp>({
			url: '/suno/sonoByCategory',
			data,
		})
	}

	// 创建音乐
	static createMusic(data: Partial<Tp.CreateMusicParams>) {
		return post({
			url: '/queue/addSunoQueue',
			data,
		})
	}

	// 获取列表
	static getMusicList(data: { size: number; page: number }) {
		return get<Tp.MusicInfoListRsp>({
			url: '/suno/getSunoList',
			data,
		})
	}

	// 删除歌曲
	static deleteMusic(data: { id: number }) {
		return get({
			url: '/suno/deleteSuno',
			data,
		})
	}

	// 获取歌曲详情
	static getMusicDetail(data: { id: number }) {
		return get<Tp.MusicInfo>({
			url: '/suno/getSunoDetail',
			data,
		})
	}

	// 获取是否允许创建音乐
	static getIsAllowCreateMusic() {
		return get({
			url: '/suno/getTaskStatus',
		})
	}

	// 分类列表 心情 风格
	static getClassifysList() {
		return get<{
			moods: Api.Suno.Classify.info[]
			styles: Api.Suno.Classify.info[]
		}>({
			url: '/suno/classifys'
		})
	}
}
