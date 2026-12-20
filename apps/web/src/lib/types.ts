export type Role = "system" | "user" | "assistant";

/** "streaming" exists only in the browser while a reply is arriving. */
export type MessageStatus = "complete" | "stopped" | "error" | "streaming";

export interface Message {
  id: string;
  role: Role;
  content: string;
  /** Reasoning text streamed by models that "think" before answering. */
  thinking?: string;
  /** The model that wrote this reply. */
  model?: string;
  status: MessageStatus;
  /** Why generation failed, when status is "error". */
  error?: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string | null;
  /** Undefined until the conversation has been opened and its messages fetched. */
  messages?: Message[];
  createdAt: string;
  updatedAt: string;
}

export interface ModelInfo {
  name: string;
  parameterSize?: string;
  capabilities: string[];
}
