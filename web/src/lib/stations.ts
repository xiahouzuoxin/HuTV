import type { Channel, Source } from '../../shared/types';
import { titleKey } from './catalog';

export interface Route {
  channel: Channel;
  source: Source;
}
export type Station = Channel & { routes: Route[] };
export function stations(rows: Route[]): Station[] {
  const groups = new Map<string, Station>();
  const urls = new Set<string>();
  for (const route of rows) {
    const { channel } = route;
    if (urls.has(channel.url)) continue;
    urls.add(channel.url);
    // Only strip resolution labels. Retain region, audio language and time shift.
    const key = titleKey(channel.name).replace(/\((?:\d{3,4}p|4k|hd)\)$/i, '');
    let station = groups.get(key);
    if (!station) {
      station = { ...channel, id: route.source.id + '|' + channel.id, routes: [] };
      groups.set(key, station);
    }
    station.routes.push(route);
  }
  return [...groups.values()];
}
