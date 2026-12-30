import { get } from '@/utils/request'

/* query globle config  */
export function fetchQueryConfigAPI<T>(data: any) {
  return get<T>({
    url: '/config/queryFronet',
    data,
    timeout: 5000,
  })
}

/* query globle menu  */
export function fetchQueryMenuAPI<T>(data: any) {
  return get<T>({
    url: '/menu/list',
    data,
  })
}
export function newFetchQueryMenuAPI<T>(data: any) {
	return get<T>({
		url: '/menu_cate/list',
		data,
	})
}
