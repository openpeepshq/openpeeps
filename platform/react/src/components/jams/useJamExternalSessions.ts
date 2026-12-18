import { useJamContext } from './JamContext';
import { useOpenpeeps } from '../../contexts/openpeeps';

/**
 * Number of hidden human observer-link sessions in the jam room, as reported
 * by the polled jam state. Recording/RTMP egress joins under a separate
 * identity class and is not counted (issue #2499). The count is dropped
 * entirely on servers predating the `observers` field, hence `?? 0`.
 */
export const useJamExternalSessions = () => {
  const { jamPost, occurrence } = useJamContext();
  const { openpeepsApi } = useOpenpeeps();
  const stateQuery = openpeepsApi.useJamState(jamPost.id, occurrence);
  return stateQuery.data?.observers ?? 0;
};
