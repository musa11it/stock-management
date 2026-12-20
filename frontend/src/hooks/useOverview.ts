import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchOverview, type Period } from '@/services/analytics.service';

const KEY = 'overview-period';

/** The dashboard and reports share one period choice, remembered for the session. */
export function useOverview(initial: Period) {
  const [period, setPeriodState] = useState<Period>((sessionStorage.getItem(KEY) as Period) || initial);
  const setPeriod = (p: Period) => {
    sessionStorage.setItem(KEY, p);
    setPeriodState(p);
  };
  const query = useQuery({
    queryKey: ['overview', period],
    queryFn: () => fetchOverview(period),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    // Numbers move with every sale and delivery, so always check on opening.
    staleTime: 0,
  });
  return { period, setPeriod, ...query };
}
