/** One independently shareable file or issuer link. */
export type WalletTicket = {
  id: string;
  name: string;
  date: string | null;
  ideaId: string | null;
  mime: string | null;
  url: string | null;
  ownerId: string;
  viewerIds: string[];
  revision: string;
  documentId: string | null;
};
