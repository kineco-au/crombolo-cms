/** What an e-mail about a comment is about (story 583): a mention, or an answer. */
export const COMMENT_MENTION = 'Crombolo.PageComment.Mention'
export const COMMENT_REPLY = 'Crombolo.PageComment.Reply'

export const isCommentAction = (actionId: string) =>
  actionId === COMMENT_MENTION || actionId === COMMENT_REPLY
