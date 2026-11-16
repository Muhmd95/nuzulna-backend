export type ConversationChannelType = 'customer_staff' | 'landlord_staff';

export type ConversationContextType =
  | 'listing'
  | 'viewing'
  | 'application'
  | 'contract'
  | 'proposal'
  | 'maintenance';

export interface CreateConversationInput {
  readonly channelType: ConversationChannelType;
  readonly contextType: ConversationContextType;
  readonly contextId: string;
  readonly participantUserId: string;
  readonly assignedStaffId?: string;
}

export interface ConversationSummary {
  readonly conversationId: string;
  readonly channelType: ConversationChannelType;
  readonly contextType: ConversationContextType;
  readonly contextId: string;
  readonly createdAt: Date;
}
