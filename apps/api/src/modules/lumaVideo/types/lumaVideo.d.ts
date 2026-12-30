declare namespace lumaVideo {
  type lumaStatus = 'pending' | 'completed' | 'processing' | 'failed' | 'succeeded' | 'running' | 'queued';

  type lumaPlatform =
    | 'lumaGo'
    | 'lumaOther'
    | 'lumaYiFeng'
    | 'lumaGPTNB'
    | 'lumaBigModel'
    | 'lumaRunwayModel'
    //柏拉图
    | 'lumaBlt'
    | 'runway_yifeng'
    | 'runway_gptnb'
    | 'runway_blt'
    | 'runway_other'
    // 可灵
    | 'keling'
    | 'lumaPikaModel'
    | 'pixversModule'
    | 'viduModule'
    | 'sora2Model'
    | 'veoModel'
    | 'seedanceModel'
    | 'wanModel'
    | 'happyhorseModel'
    | 'grokModel'
    | 'minimaxModel';

  namespace Grok {
    interface Params {
      model: 'grok-imagine-video' | 'grok-imagine-video-1.5-preview' | string;
      prompt: string;
      aspect_ratio?: '16:9' | '9:16' | '1:1' | '2:3' | '3:2' | string;
      seconds?: '6' | '10' | string;
      resolution?: '480p' | '720p' | string;
      custom_domain?: 'true' | 'false' | string;
      reference_images?: Array<{ url: string }>;
      video?: { url: string };
    }
  }

  namespace HappyHorse {
    interface CreateParams {
      model: 'happyhorse-1.0-t2v' | 'happyhorse-1.0-i2v';
      input: {
        prompt: string;
        media?: Array<{
          type: 'first_frame';
          url: string;
        }>;
      };
      parameters: {
        resolution?: '720P' | '1080P';
        duration?: number;
        ratio?: string;
      };
    }
  }

  namespace MiniMax {
    interface Params {
      model: 'MiniMax-Hailuo-2.3' | 'MiniMax-Hailuo-2.3-Fast' | 'S2V-01';
      prompt: string;
      duration?: number;
      resolution?: '1080P' | '768P';
      prompt_optimizer?: boolean;
      first_frame_image?: string;
      last_frame_image?: string;
      subject_reference?: {
        type: 'character';
        image: string[];
      }[];
    }

    interface Response {
      task_id: string;
      base_resp: {
        status_code: number;
        status_msg: string;
      };
    }

    interface TaskInfo {
      task_id: string;
      status: 'Preparing' | 'Queueing' | 'Processing' | 'Success' | 'Fail';
      file_id?: string;
      video_width?: number;
      video_height?: number;
      base_resp: {
        status_code: number;
        status_msg: string;
      };
    }

    interface FileInfo {
      file: {
        file_id: string;
        bytes: number;
        created_at: number;
        filename: string;
        purpose: string;
        download_url: string;
      };
      base_resp: {
        status_code: number;
        status_msg: string;
      };
    }
  }

  interface lumaBody {
    user_prompt: string;
    aspect_ratio: string;
    expand_prompt: string | boolean;
    image_url: string;
  }

  interface lumaExtendBody {
    user_prompt: string;
    aspect_ratio: string;
    expand_prompt: boolean;
    video_url: string;
    image_ed_url?: string;
    task_id?: string;
  }

  interface lumaOtherQuery {
    id: string;
    server_id: string;
    loumaPlatform: lumaPlatform;
    task_id?: string;
  }

  interface lumaRsponse {
    speechJoins?: boolean[];
    speechTiming?: ('retimed' | 'matched' | 'unverified')[];
    created_at: string;
    estimate_wait_seconds: null | string;
    id: string;
    liked: string;
    prompt: string;
    state: lumaStatus;
    video: null | lumaVideo;
    progress?: string | number;
    last_frame_url?: string;
    output_format?: 'mp4' | 'mov';
    draft?: boolean;
    draft_task_id?: string;
    draft_source_created_at?: string;
    duration?: number;
    resolution?: string;
    ratio?: string;
    error?: { code?: string; message?: string };
    usage?: { total_tokens?: number; completion_tokens?: number; tool_usage?: { web_search?: number }; [key: string]: any };
  }
  interface lumaVideo {
    height: number;
    width: number;
    url: string;
    thumbnail: string;
    download_url?: string;
  }

  interface lumaJobData {
    id: number;
    luma_video_id: string;
    server_id: string | null;
    loumaPlatform: lumaPlatform;
    timeout: number;
    mode: lumaPlatform;
  }

  interface OtherResponse {
    id: string;
    prompt: string;
    state: string;
    created_at: string;
    video: null;
    liked: null;
    estimate_wait_seconds: null;
    server_id: string;
  }

  namespace BigModel {
    type Status = 'PROCESSING' | 'SUCCESS' | 'FAIL';
    interface CreateParams {
      model: 'cogvideox';
      prompt: string;
      image_url?: string;
      request_id?: string;
      user_id?: string;
    }
    interface CreateResponse {
      request_id: string;
      id: string; //任务订单id 查询使用此订单号
      model: string; //本次调用的模型名称
      task_status: Status; //处理状态，PROCESSING（处理中），SUCCESS（成功），FAIL（失败）。需通过查询获取结果
    }
    interface QueryOrderResponse {
      model: 'cogvideox'; //本次调用的模型名称
      video_result?: VideoResult[];
      task_status: Status;
      request_id: string;
      id: string;
    }
    interface VideoResult {
      url: string;
      cover_image_url: string;
    }
  }

  namespace RunwayModel {
    type Status = '0' | '1' | '2' | '3'; // 0.上游图片处理中当作处理中就好 1:处理中 2:成功 3:失败

    interface CreateParams {
      callback_url: string;
      prompt: string;
      model: 'gen3';
      image: string;
      options: {
        seconds: number;
      };
    }

    interface CreateResponse {
      code: number;
      msg: string;
      data: {
        task_id: string;
      };
      exec_time: number;
      ip: string;
    }

    interface lumaRsponse {
      created_at: string;
      id;
      state;
    }

    interface QueryOrderResponse {
      code: number;
      msg: string;
      data: {
        task_id: string;
        status: Status;
        prompt: string;
        video_url: string;
        msg?: any;
        point: string;
        refund: string;
        create_time: string;
        update_time: string;
      };
      exec_time: number;
      ip: string;
    }
  }

  // 可灵
  namespace KeLing {
    interface Info {
      code: number;
      message: string;
      request_id: string;
      data: Data;
    }
    interface Data {
      task_id: string;
      task_status: 'submitted' | 'processing' | 'succeed' | 'failed' | 'created' | 'queueing' | 'success';
      task_status_msg: string;
      created_at: number;
      updated_at: number;
      task_result?: Taskresult;
    }

    interface Taskresult {
      videos: Video[];
    }

    interface Video {
      id: string;
      url: string;
      duration: string;
    }

    interface Params {
      /**
       * 生成视频的画面纵横比，可选，枚举值：16:9, 9:16, 1:1
       */
      aspect_ratio?: string;
      /**
       * 本次任务结果回调通知地址，可选
       */
      callback_url?: string;
      external_task_id?: string;
      /**
       * 控制摄像机运动的协议，可选，未指定则智能匹配
       */
      camera_control?: CameraControl;
      /**
       * 生成视频的自由度，可选，值越大，相关性越强，取值范围：[0,1]
       */
      cfg_scale?: number;
      /**
       * 生成视频时长，单位秒，可选，枚举值：5，10
       */
      duration?: string;
      resolution?: string;
      watermark?: boolean;
      watermark_info?: { enabled: boolean };
      /**
       * 生成视频的模式，可选，枚举值：std（高性能）或 pro（高表现）
       */
      mode?: string;
      model?: string;
      /**
       * 负向文本提示，可选，不能超过200个字符
       */
      negative_prompt?: string;
      /**
       * 正向文本提示，必须，不能超过500个字符
       */
      prompt: string;
      [property: string]: any;
    }

    /**
     * 控制摄像机运动的协议，可选，未指定则智能匹配
     */
    interface CameraControl {
      /**
       * 包含六个字段，用于指定摄像机的运动或变化
       */
      config?: Config;
      type?: Type;
      [property: string]: any;
    }

    /**
     * 包含六个字段，用于指定摄像机的运动或变化
     */
    interface Config {
      /**
       * 水平运镜，可选，取值范围：[-10, 10]
       */
      horizontal?: number;
      /**
       * 水平摇镜，可选，取值范围：[-10, 10]
       */
      pan?: number;
      /**
       * 旋转运镜，可选，取值范围：[-10, 10]
       */
      roll?: number;
      /**
       * 垂直摇镜，可选，取值范围：[-10, 10]
       */
      tilt?: number;
      /**
       * 垂直运镜，可选，取值范围：[-10, 10]
       */
      vertical?: number;
      /**
       * 变焦，可选，取值范围：[-10, 10]
       */
      zoom?: number;
      [property: string]: any;
    }

    enum Type {
      DownBack = 'down_back',
      ForwardUp = 'forward_up',
      LeftTurnForward = 'left_turn_forward',
      RightTurnForward = 'right_turn_forward',
      Simple = 'simple',
    }

    export interface ImageParams {
      /**
       * 本次任务结果回调通知地址，可选
       */
      callback_url?: string;
      external_task_id?: string;
      /**
       * 生成视频的自由度，可选，值越大相关性越强，取值范围：[0, 1]
       */
      cfg_scale?: number;
      /**
       * 生成视频时长，单位秒，可选，枚举值：5，10（包含尾帧的请求仅支持5秒）
       */
      duration?: string;
      aspect_ratio?: string;
      resolution?: string;
      watermark?: boolean;
      watermark_info?: { enabled: boolean };
      /**
       * 参考图像，必须，支持Base64编码或图片URL，支持.jpg / .jpeg / .png格式，大小不能超过10MB，分辨率不小于300*300px
       */
      image: string;
      /**
       * 参考图像 - 尾帧控制，可选，支持Base64编码或图片URL，支持.jpg / .jpeg / .png格式，大小不能超过10MB，分辨率不小于300*300px
       */
      image_tail?: string;
      /**
       * 生成视频的模式，可选，枚举值：std（高性能）或 pro（高表现）
       */
      mode?: string;
      model?: string;
      /**
       * 负向文本提示，可选，不能超过200个字符
       */
      negative_prompt?: string;
      /**
       * 正向文本提示， 可选，不能超过500个字符
       */
      prompt?: string;
      [property: string]: any;
    }
  }

  namespace Vidu {
    interface Params {
      model: string;
      style?: string;
      images?: string[];
      prompt: string;
      duration: number;
      seed?: number;
      aspect_ratio?: string;
      resolution?: string;
      template?: string;
      subjectsList?: Array<{
        id: string;
        images: string[];
        voice_id?: string;
      }>;
      subjects?: Array<{
        id: string;
        images: string[];
        voice_id?: string;
      }>;
      audio?: boolean;
    }

    interface Response {
      task_id: string;
      state: string;
      model: string;
      prompt: string;
      images: string[];
      duration: number;
      seed: number;
      created_at: number;
    }
  }

  namespace Pixverse {
    interface Params {
      /**
       * Aspect ratio (16:9, 4:3, 1:1, 3:4, 9:16)
       */
      aspect_ratio: string;
      /**
       * Video duration (5, 8 seconds, --model=v3.5 only allows 5,8; --quality=1080p does not
       * support 8s)
       */
      duration: number;
      /**
       * Model version (only supports v3.5)
       */
      model: string;
      /**
       * Motion mode (normal, fast, --fast only available when duration=5; --quality=1080p does
       * not support fast)
       */
      motion_mode?: string;
      /**
       * Negative prompt
       */
      negative_prompt?: string;
      /**
       * Prompt
       */
      prompt: string;
      /**
       * Video quality ("360p"(Turbo model), "540p", "720p", "1080p")
       */
      quality: string;
      /**
       * Random seed, range: 0 - 2147483647
       */
      seed?: number;
      /**
       * Style (effective when model=v3.5, "anime", "3d_animation", "clay", "comic", "cyberpunk")
       * Do not include style parameter unless needed
       */
      style?: string;
      /**
       * Template ID (template_id must be activated before use)
       */
      template_id?: number;
      /**
       * Watermark (true: add watermark, false: no watermark)
       */
      water_mark?: boolean;
      [property: string]: any;
    }

    interface Response {
      ErrCode: number;
      ErrMsg: string;
      Resp: {
        video_id: number;
      };
    }

    interface QueryResponse {
      ErrCode: number;
      ErrMsg: string;
      Resp: {
        create_time: string;
        id: number;
        modify_time: string;
        negative_prompt: string;
        outputHeight: number;
        outputWidth: number;
        prompt: string;
        resolution_ratio: number;
        seed: number;
        size: number;
        status: number;
        style: string;
        url: string;
      };
    }
  }

  namespace Sora2 {
    type Model = 'sora-2' | 'sora-2-pro';
    type AspectRatio = '16:9' | '9:16';
    type Duration = '10' | '15' | '25';

    interface CreateParams {
      prompt: string;
      model: Model;
      images?: string[];
      aspect_ratio?: AspectRatio;
      hd?: boolean;
      duration?: Duration;
      notify_hook?: string;
      watermark?: boolean;
      private?: boolean;
    }

    interface CreateResponse {
      task_id: string;
    }

    interface QueryResponse {
      created_at: string;
      estimate_wait_seconds: null | string;
      id: string;
      liked: string | null;
      prompt: string;
      state: lumaStatus;
      video: null | lumaVideo;
    }
  }

  // Pike

  namespace Pika {
    interface InfoB {
      id: string;
    }

    interface Info {
      code: number;
      message: string;
      request_id: string;
      data: Data;
    }
    interface Data {
      id: string;
      promptText: string;
      videos: [
        {
          id: string;
          status: 'running' | 'finished' | 'failed' | 'pending' | 'queued' | '';
          seed: string;
          resultUrl: string;
          sharingUrl: string;
          videoPoster: string;
          imageThumb: string;
          duration: number;
          error: string;
          progress: number;
        },
      ];
    }

    interface Params {
      pikaffect?: string;
      promptText: string;
      model?: string;
      image?: string;
      video?: string;
      options?: {
        aspectRatio?: number;
        frameRate?: number;
        camera?: {
          pan?: string;
          tilt?: string;
          rotate?: string;
          zoom?: string;
        };
        parameters?: {
          guidanceScale?: number;
          motion?: number;
          negativePrompt?: string;
        };
        extend?: boolean;
      };
      [property: string]: any;
    }

    enum Type {
      DownBack = 'down_back',
      ForwardUp = 'forward_up',
      LeftTurnForward = 'left_turn_forward',
      RightTurnForward = 'right_turn_forward',
      Simple = 'simple',
    }
  }
}
