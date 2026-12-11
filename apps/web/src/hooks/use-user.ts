import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/constants/query-key';
import { userService } from '@/services/user.service';

export const getMyInfo = () => {
  return useQuery({
    queryKey: [queryKeys.user],
    queryFn: userService.getMe,
    select: ({ data }) => data,
  });
};
