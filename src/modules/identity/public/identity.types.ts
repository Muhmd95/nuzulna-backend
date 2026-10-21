/** Minimum public identity shape; never expose credential data here. */
export interface UserSummary {
  readonly id: string;
  readonly displayName: string;
}
