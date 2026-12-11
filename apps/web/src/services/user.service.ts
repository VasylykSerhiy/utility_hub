import type { IUser } from '@workspace/types';

import { API, apiAuth } from '@/lib/axios';

export const userService = {
  getMe: async () => apiAuth.get<IUser>(API.ME),
};
