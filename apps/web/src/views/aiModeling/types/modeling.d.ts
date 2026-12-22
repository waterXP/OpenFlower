declare namespace Modeling {
  type Mode = "tripo3d"

  type Tripo3dVersion = "v2.0-20240919" | "v1.4-20240625" | "v1.3-20240522" | "default" | undefined

  type Status =
    "queued"
    | "running"
    | "success"
    | "failed"
    | "cancelled"
    | "unknown"
    | "banned"
    | "expired"

  /**
  * tripo3d的生成类型
  */
  type Tripo3dType =
    "text_to_model"
    | "image_to_model"
    | "multiview_to_model"
    // | "refine_model"

  type BaseProps = {
    "text_to_model":TextProp
    "image_to_model":ImageProp
    "multiview_to_model":ViewProp
  }

  type ResProps = TextResProp | ImageResProp | ViewResProp

  type PublicProps ={
    model_version?:Tripo3dVersion
    model_seed?:number | null
  }

  interface TextProp extends PublicProps {
    type: "text_to_model"
    prompt:string
    negative_prompt:string
    text_seed?:number

    // 只有 version = v2.0-20240919 有的属性
    face_limit?:number
    texture?:boolean
    pbr?:boolean
    texture_seed?:number
  }

  interface ImageProp  extends PublicProps {
    type: "image_to_model"
    fileList:string[]
    // 只有 version = v2.0-20240919 有的属性
    face_limit?:number
    texture?:boolean
    pbr?:boolean
    texture_seed?:number
  }

  interface ViewProp  extends PublicProps {
    type:"multiview_to_model"
    fileList:string[]
    viewMode?:"LEFT" | "RIGHT"
    orthographic_projection?:boolean
  }

  interface ModelingInfo {
    id: number;
    createdAt: string;
    updatedAt: string;
    deletedAt: string;
    model: string;
    userId: number;
    jobId: string;
    extraParam: null | any;
    type: Tripo3dType;
    prompt: string;
    negative_prompt: string;
    text_seed:number;
    model_seed: number;
    task_id: string;
    imgUrl: string;
    progress: number | null;
    durationSpent: number;
    filePath: string;
    imagePath: string;
    status: Status | null;
    rec: 0|1;
    failed_reason: string;
    create_time: number;
    draft_model_task_id: string;
    orthographic_projection: null | any;
    mode: "LEFT" | "RIGHT";
    texture?:boolean
    pbr?:boolean
    texture_seed?:number
    face_limit?:number
    model_version:Tripo3dVersion
    orginFiles:string
  }
  interface ModelingList{
    rows: ModelingInfo[]
    count: number
  }
}