import { wishDelete, wishGet, wishPost } from '@/utils/request'

export const ModelingApi = {
  addModelingTask: async (data: Modeling.ResProps) => {
    return wishPost<Modeling.ModelingInfo | undefined>({
      url: '/queue/addModelingTask',
      data,
    })
  },

  list: async (data: { page: number; pageSize: number }) => {
    return wishGet<Modeling.ModelingList>({
      url: '/modeling/list',
      data,
    })
  },

  delete: async (id: number) => {
    return wishDelete({
      url: '/modeling/del',
      data: { id },
    })
  },
}
