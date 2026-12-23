import { compileNetwork } from '@/common/utils/compileNetwork';
import { getTokenCount } from './openai';
import { Logger } from '@nestjs/common';
import axios from 'axios';
import { createPublicOnlyAgents, normalizePublicHttpTarget } from '@/common/utils/publicHttpTarget';
import { kmDefinition } from '../modelDisplayConfig/km';
import { kmChatTransport } from './km-chat-transport';

type ToolCall = {
  id?: string;
  name: string;
  args?: any;
};

type NativeChatParams = {
  km?: boolean;
  messages: { role: string; content: any; name?: string; tool_call_id?: string; contentBlocks?: any }[];
  apiKey: string;
  model: string;
  temperature?: number;
  proxyUrl?: string;
  enableTools?: boolean;
  thinkingEnabled?: boolean;
  reasoningEffort?: string;
  thinkingBudget?: number;
  onProgress?: (data: { text: string; reasoningContent?: string; id?: string; isFinish?: boolean }) => void;
  maxIterations?: number;
  restrictToPublicUrl?: boolean;
};

type NativeChatResult = {
  id?: string;
  text: string;
  tool_calls?: any[];
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number; estimated?: boolean };
  reasoningContent?: string;
};

function extractReasoningContent(message: any): string {
  if (!message) return '';
  const direct = message.reasoning_content ?? message.reasoningContent ?? message.reasoning_summary
    ?? message.reasoningSummary ?? message.reasoning ?? message.thinking;
  if (typeof direct === 'string') return direct;
  if (Array.isArray(message.content)) {
    return message.content
      .filter((part: any) => ['reasoning', 'thinking', 'reasoning_content'].includes(part?.type))
      .map((part: any) => part?.text ?? part?.content ?? '')
      .filter(Boolean)
      .join('');
  }
  return '';
}

async function consumeSseStream(stream: any, onEvent: (payload: any) => void) {
  // A transport chunk can end in the middle of a UTF-8 character or a JSON line.
  const decoder = new TextDecoder();
  let buffer = '';
  function consumeLine(line: string) {
    const trimmed = line.trim();
    if (!trimmed || /^(?:event|id|retry)?:/.test(trimmed)) return;
    const raw = trimmed.replace(/^data:\s*/, '');
    if (!raw || raw === '[DONE]') return;
    let event: any;
    try {
      event = JSON.parse(raw);
    } catch {
      throw new Error('模型返回了无效的流式数据');
    }
    if (event?.error || event?.type === 'response.failed' || event?.type === 'response.incomplete') {
      throw new Error('模型流式响应未完成');
    }
    onEvent(event);
  }
  for await (const chunk of stream) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) consumeLine(line);
  }
  consumeLine(buffer + decoder.decode());
}

function safeCalc(expression: string) {
  const cleaned = expression.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().,]+$/.test(cleaned)) {
    return 'Invalid expression';
  }
  try {
    // eslint-disable-next-line no-new-func
    const result = Function(`"use strict"; return (${cleaned});`)();
    return String(result);
  } catch (error) {
    return 'Calculation error';
  }
}

function normalizeToolArgs(input: any) {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      return null;
    }
  }
  return input && typeof input === 'object' && !Array.isArray(input) ? input : null;
}

function buildOpenAiUrl(proxyUrl?: string) {
  const fallback = 'https://api.openai.com/v1/chat/completions';
  if (!proxyUrl) return fallback;
  const trimmed = proxyUrl.endsWith('/') ? proxyUrl.slice(0, -1) : proxyUrl;
  if (trimmed.includes('/v1/chat/completions')) return trimmed;
  if (trimmed.includes('/chat/completions')) return trimmed;
  const base = trimmed.includes('/v1') ? trimmed : `${trimmed}/v1`;
  return `${base}/chat/completions`;
}

function buildResponsesUrl(proxyUrl?: string) {
  const fallback = 'https://api.openai.com/v1/responses';
  if (!proxyUrl) return fallback;
  const trimmed = proxyUrl.endsWith('/') ? proxyUrl.slice(0, -1) : proxyUrl;
  if (trimmed.includes('/v1/responses')) return trimmed;
  const base = trimmed.replace(/\/v1\/(?:chat\/completions|responses)$/i, '').replace(/\/chat\/completions$/i, '');
  return `${base.endsWith('/v1') ? base : `${base}/v1`}/responses`;
}

function normalizeGeminiBaseUrl(proxyUrl?: string) {
  if (!proxyUrl) return 'https://generativelanguage.googleapis.com';
  const trimmed = proxyUrl.endsWith('/') ? proxyUrl.slice(0, -1) : proxyUrl;
  return trimmed.replace(/\/v1$/i, '');
}

function isGeminiModel(model?: string) {
  return Boolean(model && /gemini/i.test(model));
}

function isClaudeModel(model?: string) {
  return Boolean(model && /claude|anthropic/i.test(model));
}

function toOpenAIContent(content: any) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content;
  const parts: any[] = [];
  for (const block of content) {
    if (!block) continue;
    if (typeof block === 'string') {
      parts.push({ type: 'text', text: block });
      continue;
    }
    if (block.type === 'text') {
      parts.push({ type: 'text', text: block.text ?? '' });
      continue;
    }
    if (block.type === 'image_url') {
      const imageUrl = typeof block.image_url === 'string' ? block.image_url : block.image_url?.url;
      if (imageUrl) {
        parts.push({ type: 'image_url', image_url: { url: imageUrl } });
      }
      continue;
    }
    if (block.type === 'image') {
      if (block.data) {
        const mimeType = block.mimeType || block.mime_type || 'image/*';
        parts.push({ type: 'image_url', image_url: { url: `data:${mimeType};base64,${block.data}` } });
        continue;
      }
      const url = block.url || block.fileId;
      if (url) {
        parts.push({ type: 'image_url', image_url: { url } });
      }
      continue;
    }
  }
  return parts.length ? parts : '';
}

function toGeminiContent(content: any) {
  if (typeof content === 'string') return [{ text: content }];
  if (!Array.isArray(content)) return content;
  return content
    .map((block) => {
      if (!block) return null;
      if (block.type === 'text') {
        return { text: block.text ?? '' };
      }
      if (block.type === 'image_url') {
        const imageUrl = typeof block.image_url === 'string' ? block.image_url : block.image_url?.url;
        if (!imageUrl) return null;
        return {
          file_data: {
            mime_type: block.mime_type || block.mimeType || 'image/*',
            file_uri: imageUrl,
          },
        };
      }
      if (block.type === 'image') {
        if (block.source_type === 'base64' || block.data) {
          return {
            inline_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              data: block.data,
            },
          };
        }
        if (block.fileId) {
          return {
            file_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              file_uri: block.fileId,
            },
          };
        }
        if (block.url) {
          return {
            file_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              file_uri: block.url,
            },
          };
        }
      }
      if (['audio', 'video', 'file'].includes(block.type)) {
        if (block.source_type === 'base64' || block.data) {
          return {
            inline_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              data: block.data,
            },
          };
        }
        if (block.fileId) {
          return {
            file_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              file_uri: block.fileId,
            },
          };
        }
        if (block.url) {
          return {
            file_data: {
              mime_type: block.mimeType || block.mime_type || 'application/octet-stream',
              file_uri: block.url,
            },
          };
        }
      }
      return null;
    })
    .filter(Boolean);
}

function buildGeminiContents(messages: any[]) {
  const contents: any[] = [];
  for (const msg of messages) {
    if (!msg) continue;
    if (msg.role === 'tool' || msg.role === 'function') {
      const toolName = msg.name || msg.tool_name || msg.tool || msg.tool_call_id;
      if (!toolName) continue;
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: toolName,
              response: {
                name: toolName,
                content: String(msg.content ?? ''),
              },
            },
          },
        ],
      });
      continue;
    }
    if (msg.role === 'system') continue;
    const parts = toGeminiContent(msg.contentBlocks ?? msg.content);
    if (!parts || !Array.isArray(parts) || parts.length === 0) continue;
    const role = msg.role === 'assistant' ? 'model' : 'user';
    contents.push({ role, parts });
  }
  return contents;
}

function extractSystemInstruction(messages: any[]) {
  const sys = messages.find((m) => m?.role === 'system');
  if (!sys) return undefined;
  const content = sys.contentBlocks ?? sys.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((b) => (b?.type === 'text' ? b?.text : b?.text || '')).join('');
  }
  if (typeof content === 'object' && typeof content.text === 'string') return content.text;
  return undefined;
}

const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'search_web',
      description: 'Search the web for recent information or sources relevant to the user question.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calc',
      description: 'Do a simple calculation and return the result.',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string' },
        },
        required: ['expression'],
      },
    },
  },
];

function toResponsesInput(messages: NativeChatParams['messages']) {
  return messages.map((message: any) => {
    if (message.role === 'tool' || message.role === 'function') {
      return {
        type: 'function_call_output',
        call_id: message.call_id || message.tool_call_id || message.name,
        output: String(message.content ?? ''),
      };
    }
    const content = toOpenAIContent(message.contentBlocks ?? message.content);
    // Assistant history is output content even when replayed in request input.
    const textBlock = (text: string) => message.role === 'assistant'
      ? { type: 'output_text', text, annotations: [] }
      : { type: 'input_text', text };
    const blocks = Array.isArray(content)
      ? content.map((part: any) => part.type === 'text'
        ? textBlock(part.text ?? '')
        : part.type === 'image_url'
          ? { type: 'input_image', image_url: part.image_url?.url || part.image_url }
          : part)
      : [textBlock(String(content ?? ''))];
    return { role: message.role, content: blocks };
  });
}

function toResponsesTools() {
  return TOOL_DEFS.map((tool) => ({
    type: 'function',
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
  }));
}

// Some gateways omit streamed items from response.completed. Prefer the final
// snapshot, matching function calls by call_id even if the item id changed.
function mergeResponseOutput(completed: any[], streamed: Iterable<any>) {
  const output = [...completed];
  for (const item of streamed) {
    const match = output.findIndex(part =>
      (item.id && item.id === part.id) || (item.call_id && item.call_id === part.call_id),
    );
    if (match < 0) output.push(item);
    else if (item.type === 'function_call' && !output[match].arguments) {
      output[match] = { ...output[match], arguments: item.arguments };
    }
  }
  return output;
}

function extractResponsesOutput(response: any) {
  let text = typeof response?.output_text === 'string' ? response.output_text : '';
  let reasoning = '';
  const toolCalls: ToolCall[] = [];
  for (const item of response?.output || []) {
    if (item?.type === 'message') {
      for (const part of item.content || []) {
        if (part?.type === 'output_text' && !text) text += part.text || '';
        if (typeof part === 'string' && !text) text += part;
      }
    }
    if (item?.type === 'reasoning') {
      reasoning += (item.summary || [])
        .filter((part: any) => part?.type === 'summary_text')
        .map((part: any) => part.text || '')
        .join('');
    }
    if (item?.type === 'function_call') {
      toolCalls.push({ id: item.call_id || item.id, name: item.name, args: item.arguments || '{}' });
    }
  }
  if (!text && Array.isArray(response?.output)) {
    text = response.output
      .filter((item: any) => item?.type === 'output_text' || item?.type === 'text')
      .map((item: any) => item.text || item.content || '')
      .filter(Boolean)
      .join('');
  }
  // A few OpenAI-compatible gateways return a Chat Completions-shaped object
  // from the Responses endpoint. Keep this fallback so an otherwise valid
  // answer is not rendered as an empty response.
  if (!text) {
    const message = response?.choices?.[0]?.message || response?.message;
    text = typeof message?.content === 'string' ? message.content : '';
  }
  return { text, reasoning, toolCalls };
}

async function runToolCall(toolCall: ToolCall) {
  const toolName = toolCall.name;
  const rawArgs = toolCall.args;
  const parsedArgs = normalizeToolArgs(rawArgs);
  if (toolName === 'search_web') {
    const query = parsedArgs?.query;
    if (!query) return 'No query provided';
    return await compileNetwork(String(query));
  }
  if (toolName === 'calc') {
    const expression = parsedArgs?.expression;
    if (!expression) return 'No expression provided';
    return safeCalc(String(expression));
  }
  return 'Tool not found';
}

function checkToolRound(iteration: number, maxIterations: number) {
  if (iteration >= maxIterations) throw new Error('工具调用已达到轮次上限，请简化问题后重试');
}

type ChatToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

function appendChatToolCalls(calls: Map<number, ChatToolCall>, deltas: any[]) {
  for (const [position, delta] of deltas.entries()) {
    const index = delta.index ?? position;
    const call = calls.get(index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
    if (delta.id) call.id = delta.id;
    if (delta.function?.name) call.function.name = delta.function.name;
    call.function.arguments += delta.function?.arguments ?? '';
    calls.set(index, call);
  }
}

function completeChatToolCalls(calls: Map<number, ChatToolCall>, finishReason?: string) {
  if (!calls.size && finishReason !== 'tool_calls') return [];
  const ordered = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
  if (!ordered.length || !['tool_calls', 'stop'].includes(finishReason) ||
    ordered.some(call => !call.id || !call.function.name || !normalizeToolArgs(call.function.arguments))) {
    throw new Error('模型返回的工具调用不完整');
  }
  return ordered;
}

async function runOpenAiChat(params: NativeChatParams): Promise<NativeChatResult> {
  const {
    messages, apiKey, model, temperature = 0.8, proxyUrl, enableTools = false, maxIterations = 3,
    restrictToPublicUrl = false, thinkingEnabled = false, reasoningEffort, thinkingBudget, onProgress,
  } = params;
  const targetStarted = Date.now();
  const transport = params.km ? await kmChatTransport(proxyUrl) : undefined;
  const target = buildOpenAiUrl(proxyUrl);
  const url = restrictToPublicUrl && !transport ? await normalizePublicHttpTarget(target) : target;
  const agents = transport ?? (restrictToPublicUrl ? createPublicOnlyAgents() : {});
  const targetMs = Date.now() - targetStarted;
  const openaiMessages: any[] = messages.map((msg) => {
    if (msg.role === 'tool' || msg.role === 'function') {
      return {
        role: 'tool',
        tool_call_id: msg.tool_call_id || msg.name,
        content: String(msg.content ?? ''),
      };
    }
    return {
      role: msg.role,
      content: toOpenAIContent(msg.contentBlocks ?? msg.content),
      name: msg.name,
    };
  });

  const useStream = Boolean(onProgress);
  let text = '';
  let toolCalls: any[] = [];
  let iter = 0;
  let responseId: string | undefined;
  let reasoningContent = '';

  let upstreamUsage: NativeChatResult['usage'];
  function recordUsage(usage: any) {
    if (!params.km || !Number.isSafeInteger(usage?.prompt_tokens) || !Number.isSafeInteger(usage?.completion_tokens)) return;
    const prompt_tokens = (upstreamUsage?.prompt_tokens ?? 0) + usage.prompt_tokens;
    const completion_tokens = (upstreamUsage?.completion_tokens ?? 0) + usage.completion_tokens;
    upstreamUsage = { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens };
  }

  while (iter <= maxIterations) {
    const payload: any = {
      model,
      messages: [...openaiMessages],
    };
    if (!(thinkingEnabled && !isClaudeModel(model) && reasoningEffort)) payload.temperature = temperature;
    if (useStream) payload.stream = true;
    if (params.km && useStream) payload.stream_options = { include_usage: true };
    if (thinkingEnabled) {
      if (isClaudeModel(model)) {
        payload.thinking = { type: 'enabled', budget_tokens: thinkingBudget || 4096 };
        payload.max_tokens = Math.max((thinkingBudget || 4096) + 1024, 8192);
      } else if (reasoningEffort) {
        payload.reasoning_effort = reasoningEffort;
      }
    }
    const efforts = params.km && kmDefinition('chat', model)?.capabilities.reasoningEfforts;
    if (efforts?.length) {
      payload.thinking = { type: thinkingEnabled ? 'enabled' : 'disabled' };
      if (thinkingEnabled) {
        delete payload.temperature;
        payload.reasoning_effort = efforts.includes(reasoningEffort) ? reasoningEffort : efforts[0];
      }
    }
    if (enableTools) {
      payload.tools = TOOL_DEFS;
      payload.tool_choice = 'auto';
    }
    Logger.debug(`openai request model=${model} tools=${enableTools} stream=${useStream} targetMs=${targetMs} round=${iter + 1}`, 'NativeChat');
    const res = await axios.post(url, payload, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      maxRedirects: 0,
      ...agents,
      ...(useStream ? { responseType: 'stream' as const } : {}),
    });
    let message: any;
    if (useStream) {
      const calls = new Map<number, ChatToolCall>();
      let streamText = '';
      let streamReasoning = '';
      let finishReason: string | undefined;
      await consumeSseStream(res.data, (event) => {
        recordUsage(event?.usage);
        const choice = event?.choices?.[0] || {};
        const delta = choice?.delta || choice?.message || {};
        const textDelta = typeof delta?.content === 'string' ? delta.content : '';
        const reasoningDelta = extractReasoningContent(delta);
        streamText += textDelta;
        streamReasoning += reasoningDelta;
        if (delta.tool_calls) appendChatToolCalls(calls, delta.tool_calls);
        if (choice.finish_reason) finishReason = choice.finish_reason;
        if (event?.id) responseId = event.id;
        // A tool round ends one model request, not the user's answer.
        const finished = Boolean(choice.finish_reason) && !calls.size && finishReason !== 'tool_calls';
        if (textDelta || reasoningDelta || finished) {
          onProgress?.({
            id: responseId,
            text: text + streamText,
            reasoningContent: reasoningContent + streamReasoning || undefined,
            isFinish: finished,
          });
        }
      });
      message = {
        content: streamText,
        reasoning_content: streamReasoning,
        tool_calls: completeChatToolCalls(calls, finishReason),
      };
      text += streamText;
    } else {
      recordUsage(res.data?.usage);
      message = res?.data?.choices?.[0]?.message;
      responseId = message?.id || res?.data?.id;
      text = typeof message?.content === 'string' ? message.content : JSON.stringify(message?.content ?? '');
    }
    const roundReasoning = extractReasoningContent(message);
    reasoningContent += roundReasoning;
    toolCalls = message?.tool_calls || [];
    if (!enableTools || !toolCalls.length) {
      break;
    }
    checkToolRound(iter, maxIterations);
    openaiMessages.push({
      role: 'assistant',
      content: message?.content ?? '',
      ...(roundReasoning && { reasoning_content: roundReasoning }),
      tool_calls: toolCalls,
    });
    for (const call of toolCalls) {
      const toolName = call?.function?.name || call?.name;
      const rawArgs = call?.function?.arguments || call?.args;
      const toolResult = await runToolCall({ id: call?.id, name: toolName, args: rawArgs });
      openaiMessages.push({
        role: 'tool',
        tool_call_id: call?.id || toolName,
        content: String(toolResult ?? ''),
      });
    }
    iter += 1;
  }

  const promptTokens = getTokenCount(messages);
  const completionTokens = getTokenCount(text);
  return {
    id: responseId,
    text,
    reasoningContent: reasoningContent || undefined,
    tool_calls: toolCalls,
    usage: upstreamUsage ?? {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      estimated: true,
    },
  };
}

async function runOpenAiResponses(params: NativeChatParams): Promise<NativeChatResult> {
  const {
    messages, apiKey, model, temperature = 0.8, proxyUrl, enableTools = false, maxIterations = 3,
    restrictToPublicUrl = false, thinkingEnabled = false, reasoningEffort, onProgress,
  } = params;
  const url = restrictToPublicUrl ? await normalizePublicHttpTarget(buildResponsesUrl(proxyUrl)) : buildResponsesUrl(proxyUrl);
  let input: any[] = toResponsesInput(messages);
  let responseId: string | undefined;
  let finalText = '';
  let finalReasoning = '';
  let toolCalls: ToolCall[] = [];

  for (let iteration = 0; iteration <= maxIterations; iteration++) {
    const payload: any = {
      model,
      input,
      stream: Boolean(onProgress),
    };
    // Responses reasoning models use reasoning.effort and summary, not the
    // Chat Completions reasoning_effort field.
    if (thinkingEnabled && reasoningEffort) {
      payload.reasoning = { effort: reasoningEffort, summary: 'auto' };
    }
    if (enableTools) payload.tools = toResponsesTools();
    // GPT-5 reasoning models (including Responses-compatible gateways) do not
    // accept temperature. Keep sampling controlled by the provider defaults.

    const useStream = Boolean(payload.stream);
    Logger.debug(`openai responses model=${model} tools=${enableTools} stream=${useStream}`, 'NativeChat');
    const response = await axios.post(url, payload, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, Accept: useStream ? 'text/event-stream' : 'application/json' },
      maxRedirects: 0,
      ...(restrictToPublicUrl ? createPublicOnlyAgents() : {}),
      ...(useStream ? { responseType: 'stream' as const } : {}),
    });

    let output: any[];
    toolCalls = [];
    if (useStream) {
      let streamText = '';
      let streamReasoning = '';
      const items = new Map<string, any>();
      await consumeSseStream(response.data, (event) => {
        responseId = event?.response?.id || event?.id || responseId;
        const type = event?.type || '';
        if (type === 'response.output_text.delta') streamText += event.delta || '';
        if (type === 'response.reasoning_summary_text.delta') streamReasoning += event.delta || '';
        if (type === 'response.output_item.added' || type === 'response.output_item.done') {
          const item = event.item;
          items.set(item.id || item.call_id, { ...item });
        }
        if (type === 'response.function_call_arguments.delta' || type === 'response.function_call_arguments.done') {
          const item = items.get(event.item_id || event.call_id);
          if (item) item.arguments = event.arguments ?? ((item.arguments || '') + (event.delta || ''));
        }
        if (type === 'response.completed') {
          // The item id identifies deltas. The call_id links the tool result.
          // Replay the completed output once, including any reasoning items.
          output = mergeResponseOutput(event.response?.output || [], items.values());
          if (output.some(item => item.type === 'function_call' &&
            (!item.call_id || !item.name || !normalizeToolArgs(item.arguments)))) {
            throw new Error('模型返回的工具调用不完整');
          }
          const parsed = extractResponsesOutput({ ...event.response, output });
          streamText = parsed.text || streamText;
          streamReasoning = parsed.reasoning || streamReasoning;
          toolCalls = parsed.toolCalls;
        }
        if (type === 'response.output_text.delta' || type === 'response.reasoning_summary_text.delta' || type === 'response.completed') {
          onProgress?.({
            id: responseId,
            text: finalText + streamText,
            reasoningContent: finalReasoning + streamReasoning || undefined,
            isFinish: type === 'response.completed' && toolCalls.length === 0,
          });
        }
      });
      if (!output && [...items.values()].some(item => item.type === 'function_call')) {
        throw new Error('模型返回的工具调用不完整');
      }
      finalText += streamText;
      finalReasoning += streamReasoning;
    } else {
      responseId = response?.data?.id || responseId;
      Logger.debug(`openai responses result id=${responseId || 'unknown'} outputItems=${Array.isArray(response?.data?.output) ? response.data.output.length : 0} hasOutputText=${Boolean(response?.data?.output_text)} choices=${Array.isArray(response?.data?.choices) ? response.data.choices.length : 0}`, 'NativeChat');
      const parsed = extractResponsesOutput(response.data);
      output = response.data?.output || [];
      finalText = parsed.text;
      finalReasoning = parsed.reasoning;
      toolCalls = parsed.toolCalls;
    }
    if (!enableTools || toolCalls.length === 0) break;
    checkToolRound(iteration, maxIterations);
    const toolOutputs = [];
    for (const call of toolCalls) {
      toolOutputs.push({
        type: 'function_call_output',
        call_id: call.id || call.name,
        output: String(await runToolCall(call)),
      });
    }
    input = input.concat(output, toolOutputs);
  }

  if (!finalText && finalReasoning) {
    Logger.warn(`openai responses returned reasoning without visible output model=${model} id=${responseId || 'unknown'}`, 'NativeChat');
  }

  const promptTokens = getTokenCount(messages);
  const completionTokens = getTokenCount(finalText);
  return {
    id: responseId,
    text: finalText,
    reasoningContent: finalReasoning || undefined,
    tool_calls: toolCalls,
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens, estimated: true },
  };
}

async function runGeminiChat(params: NativeChatParams): Promise<NativeChatResult> {
  const {
    messages, apiKey, model, temperature = 0.8, proxyUrl, enableTools = false, maxIterations = 3,
    thinkingEnabled = false, thinkingBudget, onProgress,
  } = params;
  const geminiKey = apiKey || process.env.GOOGLE_API_KEY_GEMINI || process.env.GOOGLE_API_KEY;
  if (!geminiKey) {
    throw new Error('Missing GOOGLE_API_KEY_GEMINI/GOOGLE_API_KEY for Gemini request');
  }
  const base = normalizeGeminiBaseUrl(proxyUrl);
  const modelName = model.startsWith('models/') ? model : `models/${model}`;
  const useStream = Boolean(onProgress);
  const url = `${base}/v1beta/${modelName}:${useStream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  const systemInstruction = extractSystemInstruction(messages);
  const contents = buildGeminiContents(messages);

  let currentContents = [...contents];
  let toolCalls: ToolCall[] = [];
  let iter = 0;
  let lastText = '';
  let lastReasoningContent = '';
  let responseId: string | undefined;

  while (iter <= maxIterations) {
    const payload: any = {
      contents: currentContents,
    };
    if (systemInstruction) {
      payload.systemInstruction = { parts: [{ text: systemInstruction }] };
    }
    if (typeof temperature === 'number') {
      payload.generationConfig = { temperature };
    }
    if (thinkingEnabled) {
      payload.generationConfig = {
        ...(payload.generationConfig || {}),
        thinkingConfig: { thinkingBudget: thinkingBudget || 4096, includeThoughts: true },
      };
    }
    if (enableTools) {
      payload.tools = [
        {
          functionDeclarations: TOOL_DEFS.map((tool) => tool.function),
        },
      ];
      payload.toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
    }
    Logger.debug(`gemini request model=${model} tools=${enableTools} stream=${useStream}`, 'NativeChat');
    const res = await axios.post(url, payload, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${geminiKey}`,
      },
      ...(useStream ? { responseType: 'stream' as const } : {}),
    });
    const parts: any[] = [];
    if (useStream) {
      let hasCalls = false;
      let finishReason: string | undefined;
      await consumeSseStream(res.data, (event) => {
        responseId = event.responseId || responseId;
        const candidate = event.candidates?.[0];
        if (!candidate) return;
        const delta = candidate.content?.parts || [];
        for (const part of delta) {
          parts.push(part);
          if (part.functionCall) hasCalls = true;
          // A thoughtSignature alone does not turn a text part into a thought.
          if (part.thought === true) lastReasoningContent += part.text || '';
          else lastText += part.text || '';
        }
        if (candidate.finishReason) finishReason = candidate.finishReason;
        const finished = Boolean(candidate.finishReason) && !hasCalls;
        if (finished || delta.some(part => part.text)) {
          onProgress?.({ id: responseId, text: lastText, reasoningContent: lastReasoningContent || undefined, isFinish: finished });
        }
      });
      if (hasCalls && finishReason !== 'STOP') throw new Error('模型返回的工具调用不完整');
    } else {
      responseId = res?.data?.responseId;
      parts.push(...(res?.data?.candidates?.[0]?.content?.parts || []));
      const reasoningParts = parts.filter(p => p.thought === true);
      let answerParts = parts.filter(p => p.thought !== true);
      // Some Gemini gateways mark every text part as thought.
      if (!answerParts.some(p => typeof p.text === 'string' && p.text.trim())) {
        answerParts = parts;
        lastReasoningContent = '';
      }
      lastText = answerParts.map(p => p.text || '').join('');
      lastReasoningContent += reasoningParts.map(p => p.text || '').join('');
    }
    toolCalls = parts.filter(p => p.functionCall).map(p => p.functionCall);
    if (!enableTools || !toolCalls.length) break;
    checkToolRound(iter, maxIterations);
    const responses = [];
    for (const call of toolCalls) {
      const toolResult = await runToolCall(call);
      responses.push({
        functionResponse: {
          ...(call.id && { id: call.id }),
          name: call.name,
          response: { name: call.name, content: String(toolResult ?? '') },
        },
      });
    }
    // Preserve original signed model parts and group parallel results in the next turn.
    currentContents = currentContents.concat([{ role: 'model', parts }, { role: 'user', parts: responses }]);
    iter += 1;
  }

  const promptTokens = getTokenCount(messages);
  const completionTokens = getTokenCount(lastText);
  return {
    id: responseId,
    text: lastText || '',
    reasoningContent: lastReasoningContent || undefined,
    tool_calls: toolCalls,
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      estimated: true,
    },
  };
}

async function runKmClaude(params: NativeChatParams): Promise<NativeChatResult> {
  const transport = await kmChatTransport(params.proxyUrl);
  const target = params.proxyUrl + '/v1/messages';
  const url = transport ? target : await normalizePublicHttpTarget(target);
  const system = params.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const messages: { role: string; content: any }[] = params.messages.filter(m => m.role !== 'system').map(m => {
    const content = toOpenAIContent(m.contentBlocks ?? m.content);
    return { role: m.role, content: Array.isArray(content) ? content.map(part => {
      if (part.type !== 'image_url') return part;
      const value = String(part.image_url.url);
      const data = value.match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
      return { type: 'image', source: data ? { type: 'base64', media_type: data[1], data: data[2] } : { type: 'url', url: value } };
    }) : content };
  });
  const tools = params.enableTools ? TOOL_DEFS.map(({ function: fn }) => ({
    name: fn.name, description: fn.description, input_schema: fn.parameters,
  })) : undefined;
  let input = 0, output = 0;
  for (let round = 0; ; round++) {
    const { data } = await axios.post(url, {
      model: params.model, system, messages: [...messages], max_tokens: 8192,
      ...(tools && { tools }),
      ...(params.thinkingEnabled ? { thinking: { type: 'adaptive' } } : { temperature: params.temperature ?? 0.2 }),
    }, {
      headers: { 'x-api-key': params.apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      ...(transport ?? createPublicOnlyAgents()), timeout: 180000, maxRedirects: 0,
    });
    input += Number(data.usage?.input_tokens || 0);
    output += Number(data.usage?.output_tokens || 0);
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const calls = blocks.filter(part => part.type === 'tool_use' && part.input !== undefined);
    if (tools && calls.length) {
      checkToolRound(round, params.maxIterations ?? 3);
      // Keep signed thinking blocks intact when continuing an Anthropic tool turn.
      messages.push({ role: 'assistant', content: blocks });
      const results = [];
      for (const call of calls) {
        const value = await runToolCall({ id: call.id, name: call.name, args: call.input });
        results.push({ type: 'tool_result', tool_use_id: call.id, content: String(value ?? '') });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    const text = calls.length ? JSON.stringify(calls[0].input) : blocks.filter(part => part.type === 'text').map(part => part.text).join('\n');
    if (!text) throw new Error('AI-PaaS 未返回对话内容');
    params.onProgress?.({ id: data.id, text, isFinish: true });
    return { id: data.id, text, usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output } };
  }
}

export async function runNativeChat(params: NativeChatParams): Promise<NativeChatResult> {
  if (params.km) return /^(?:anthropic[/:])?claude(?:[-_.]|$)/i.test(params.model) ? runKmClaude(params) : runOpenAiChat(params);
  const isGemini = isGeminiModel(params.model);
  if (isGemini) return runGeminiChat(params);
  if (isClaudeModel(params.model)) return runOpenAiChat(params);
  return runOpenAiResponses(params);
}
