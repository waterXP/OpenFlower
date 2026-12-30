import { defineComponent, h, markRaw } from 'vue'
import type { CanvasConnectNodeType } from '../../composables/useCanvasConnectMenu'
import TextNode from './TextNode.vue'
import ImageNode from './ImageNode.vue'
import VideoNode from './VideoNode.vue'
import MusicNode from './MusicNode.vue'
import CommentNode from './CommentNode.vue'
import NoteNode from './NoteNode.vue'
import GroupNode from './GroupNode.vue'

export type NodeCallbacks = {
  onNoteContent: (id: string, v: string) => void
  onNoteColor: (id: string, v: string) => void
  onTextContent: (id: string, v: string) => void
  onNodePatch: (id: string, patch: any, type?: 'image' | 'video' | 'music') => void
  onSelectGroup: (id: string) => void
  onOpenNoteColorMenu: (id: string) => void
  onTextFocus: (id: string) => void
  onTextBlur: (id: string) => void
  onConnectStart: (id: string, type: CanvasConnectNodeType) => void
  onConnectStartLeft: (id: string, type: CanvasConnectNodeType) => void
  onStartEditTitle: (id: string) => void
  onCommitEditTitle: (id: string, e: FocusEvent) => void
  onUploadImage: (id: string, e: Event) => void
  onImageClick: (id: string, e?: MouseEvent) => void
  onMediaLoaded: (id: string) => void
  onPreviewImage: (url: string | string[]) => void
  onSegment: (id: string) => void
  onUpscale: (id: string, factor: 2 | 4) => void
  onCrop: (id: string) => void
  onExpand: (id: string) => void
  onSplit: (id: string) => void
  onMultiAngle: (id: string) => void
  onCollage: (id: string) => void
  onRemoveWatermark: (id: string) => void
  onAddToAssets: (id: string, type: 'image' | 'video' | 'text') => void
  onUploadVideo: (id: string, e: Event) => void
  onVideoLoaded: (id: string, e: Event) => void
  onVideoMouseEnter: (id: string) => void
  onVideoMouseLeave: (id: string) => void
  onVideoClick: (id: string, e?: MouseEvent) => void
  onPreviewVideo: (payload: string | { id: string; url: string }) => void
  onVideoHd: (id: string, resolution: '720P' | '1080P') => void
  onSeedanceFinal?: (id: string) => void
  onSeedanceFinalRetry?: (id: string) => void
  onSetVideoEl: (id: string, el: HTMLVideoElement | null) => void
  onUploadAudio: (id: string, e: Event) => void
  onResolveComment: (nodeId: string, threadId: string) => void
  onDeleteComment: (nodeId: string) => void
  onDeleteNode: (id: string) => void
}

export type NodeTypeDeps = {
  canEditAudio: (id: string) => boolean
  voicePending: (id: string) => boolean
  canExpandImage: () => boolean
  getMediaToolState: (id: string) => { platformTools: boolean; toolPending: boolean }
  callbacks: NodeCallbacks
  getUserId?: () => string
  registerNodeEl: (id: string, el: Element | null) => void
}

export function createNodeTypes(deps: NodeTypeDeps) {
  const NoteNodeWrapper = markRaw(defineComponent({
    name: 'NoteNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(NoteNode, {
        id: props.id,
        data: props.data,
        selected: props.selected,
        rows: (props.data as any)?.ui?.rows ?? 3,
        isLocked: (props.data as any)?.ui?.isLocked ?? false,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        'onUpdate:content': (v: string) => deps.callbacks.onNoteContent(props.id, v),
        'onUpdate:color': (v: string) => deps.callbacks.onNoteColor(props.id, v),
        onOpenColorMenu: () => deps.callbacks.onOpenNoteColorMenu(props.id),
        onFocus: () => deps.callbacks.onTextFocus(props.id),
        onBlur: () => deps.callbacks.onTextBlur(props.id),
      })
    },
  }))

  const TextNodeWrapper = markRaw(defineComponent({
    name: 'TextNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(TextNode, {
        id: props.id,
        data: props.data,
        selected: props.selected,
        editable: (props.data as any)?.ui?.editable ?? false,
        isLocked: (props.data as any)?.ui?.isLocked ?? false,
        rows: (props.data as any)?.ui?.rows ?? 3,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        onStartEditTitle: () => deps.callbacks.onStartEditTitle(props.id),
        onCommitEditTitle: (e: FocusEvent) => deps.callbacks.onCommitEditTitle(props.id, e),
        onFocus: () => deps.callbacks.onTextFocus(props.id),
        onBlur: () => deps.callbacks.onTextBlur(props.id),
        'onUpdate:content': (v: string) => deps.callbacks.onTextContent(props.id, v),
        onConnectStart: () => deps.callbacks.onConnectStart(props.id, 'text'),
        onConnectStartLeft: () => deps.callbacks.onConnectStartLeft(props.id, 'text'),
      })
    },
  }))

  const ImageNodeWrapper = markRaw(defineComponent({
    name: 'ImageNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(ImageNode, {
        ...deps.getMediaToolState(props.id),
        canExpand: props.selected && deps.canExpandImage(),
        id: props.id,
        data: props.data,
        selected: props.selected,
        editable: (props.data as any)?.ui?.editable ?? false,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        onStartEditTitle: () => deps.callbacks.onStartEditTitle(props.id),
        onCommitEditTitle: (e: FocusEvent) => deps.callbacks.onCommitEditTitle(props.id, e),
        onUploadImage: (e: Event) => deps.callbacks.onUploadImage(props.id, e),
        onClick: (e: MouseEvent) => deps.callbacks.onImageClick(props.id, e),
        onMediaLoaded: () => deps.callbacks.onMediaLoaded(props.id),
        onPreviewImage: (url: string | string[]) => deps.callbacks.onPreviewImage(url),
        onNodePatch: (patch: any) => deps.callbacks.onNodePatch(props.id, patch, 'image'),
        onConnectStart: () => deps.callbacks.onConnectStart(props.id, 'image'),
        onConnectStartLeft: () => deps.callbacks.onConnectStartLeft(props.id, 'image'),
        onSegment: () => deps.callbacks.onSegment(props.id),
        onUpscale: (factor: 2 | 4) => deps.callbacks.onUpscale(props.id, factor),
        onCrop: () => deps.callbacks.onCrop(props.id),
        onExpand: () => deps.callbacks.onExpand(props.id),
        onSplit: () => deps.callbacks.onSplit(props.id),
        onMultiAngle: () => deps.callbacks.onMultiAngle(props.id),
        onCollage: () => deps.callbacks.onCollage(props.id),
        onRemoveWatermark: () => deps.callbacks.onRemoveWatermark(props.id),
        onAddToAssets: () => deps.callbacks.onAddToAssets(props.id, 'image'),
        onDeleteNode: () => deps.callbacks.onDeleteNode(props.id),
      })
    },
  }))

  const VideoNodeWrapper = markRaw(defineComponent({
    name: 'VideoNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(VideoNode, {
        ...deps.getMediaToolState(props.id),
        id: props.id,
        data: props.data,
        currentUserId: deps.getUserId?.(),
        selected: props.selected,
        editable: (props.data as any)?.ui?.editable ?? false,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        setVideoEl: (el: HTMLVideoElement | null) => deps.callbacks.onSetVideoEl(props.id, el),
        onStartEditTitle: () => deps.callbacks.onStartEditTitle(props.id),
        onCommitEditTitle: (e: FocusEvent) => deps.callbacks.onCommitEditTitle(props.id, e),
        onUploadVideo: (e: Event) => deps.callbacks.onUploadVideo(props.id, e),
        onLoadedmetadata: (e?: Event) => deps.callbacks.onVideoLoaded(props.id, e as Event),
        onMouseenter: () => deps.callbacks.onVideoMouseEnter(props.id),
        onMouseleave: () => deps.callbacks.onVideoMouseLeave(props.id),
        onClick: (e: MouseEvent) => deps.callbacks.onVideoClick(props.id, e),
        onPreviewVideo: (payload: any) => deps.callbacks.onPreviewVideo(payload),
        onVideoHd: (resolution: '720P' | '1080P') => deps.callbacks.onVideoHd(props.id, resolution),
        onSeedanceFinal: () => deps.callbacks.onSeedanceFinal?.(props.id),
        onSeedanceFinalRetry: () => deps.callbacks.onSeedanceFinalRetry?.(props.id),
        onNodePatch: (patch: any) => deps.callbacks.onNodePatch(props.id, patch, 'video'),
        onConnectStart: () => deps.callbacks.onConnectStart(props.id, 'video'),
        onConnectStartLeft: () => deps.callbacks.onConnectStartLeft(props.id, 'video'),
        onAddToAssets: () => deps.callbacks.onAddToAssets(props.id, 'video'),
        onDeleteNode: () => deps.callbacks.onDeleteNode(props.id),
      })
    },
  }))

  const MusicNodeWrapper = markRaw(defineComponent({
    name: 'MusicNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(MusicNode, {
        canEdit: deps.canEditAudio(props.id),
        voicePending: deps.voicePending(props.id),
        id: props.id,
        data: props.data,
        selected: props.selected,
        editable: (props.data as any)?.ui?.editable ?? false,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        onStartEditTitle: () => deps.callbacks.onStartEditTitle(props.id),
        onCommitEditTitle: (e: FocusEvent) => deps.callbacks.onCommitEditTitle(props.id, e),
        onUploadAudio: (e: Event) => deps.callbacks.onUploadAudio(props.id, e),
        onConnectStart: () => deps.callbacks.onConnectStart(props.id, 'music'),
        onConnectStartLeft: () => deps.callbacks.onConnectStartLeft(props.id, 'music'),
        onDeleteNode: () => deps.callbacks.onDeleteNode(props.id),
      })
    },
  }))

  const CommentNodeWrapper = markRaw(defineComponent({
    name: 'CommentNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(CommentNode, {
        id: props.id,
        data: props.data,
        selected: props.selected,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        onResolve: ({ nodeId, threadId }: any) => deps.callbacks.onResolveComment(nodeId, threadId),
        onDelete: ({ nodeId }: any) => deps.callbacks.onDeleteComment(nodeId),
      })
    },
  }))

  const GroupNodeWrapper = markRaw(defineComponent({
    name: 'GroupNodeWrapper',
    props: {
      id: { type: String, required: true },
      data: { type: Object, required: true },
      selected: { type: Boolean, default: false },
    },
    setup(props) {
      return () => h(GroupNode, {
        id: props.id,
        data: props.data,
        selected: props.selected,
        editable: (props.data as any)?.ui?.editable ?? true,
        registerNodeEl: (nid: string, el: Element | null) => deps.registerNodeEl(nid, el),
        onStartEditTitle: () => deps.callbacks.onStartEditTitle(props.id),
        onCommitEditTitle: (e: FocusEvent) => deps.callbacks.onCommitEditTitle(props.id, e),
        onSelect: () => deps.callbacks.onSelectGroup(props.id),
      })
    },
  }))

  return {
    note: NoteNodeWrapper,
    text: TextNodeWrapper,
    image: ImageNodeWrapper,
    video: VideoNodeWrapper,
    music: MusicNodeWrapper,
    comment: CommentNodeWrapper,
    group: GroupNodeWrapper,
  }
}
