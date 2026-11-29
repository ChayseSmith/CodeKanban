export type CloudInfo = {
  status: string;
  email?: string;
  connected: boolean;
  pending: number;
  cloud: boolean;
  readonly: boolean;
  canMigrate: boolean;
};
