import { useState } from 'react';
import type { Source, Settings } from '../../shared/types';
import { resetHealth, score } from '../lib/sourceData';
import type { useDirectory } from '../lib/useDirectory';

export function DirectoryPanel({
  directory,
  settings,
  update,
  sources,
}: {
  directory: ReturnType<typeof useDirectory>;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  sources: Source[];
}) {
  const [reset, setReset] = useState(false);
  const excluded = settings.excludedPublic ?? [];
  const enabled = settings.publicDirectory !== false;
  return (
    <section className="directory-panel">
      <header>
        <div>
          <h2>自动管理片源</h2>
          <p>
            {enabled
              ? directory.error ||
                (directory.data
                  ? '上次检查 ' + new Date(directory.data.checked).toLocaleString('zh-CN')
                  : '每天从 GitHub 检查一次公共目录')
              : '仅使用本地订阅'}{' '}
            · 不覆盖已有订阅
          </p>
        </div>
        <button
          className="button"
          disabled={!enabled || directory.busy}
          onClick={directory.refresh}
        >
          {directory.busy ? '正在检查…' : '立即更新'}
        </button>
      </header>
      <div className="directory-options">
        {(
          [
            ['publicDirectory', '获取公共片源'],
            ['smartSources', '智能选源'],
            ['failover', '失败自动换线'],
            ['combineLive', '聚合直播频道'],
          ] as const
        ).map(([k, label]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={settings[k] !== false}
              onChange={(e) => update({ [k]: e.target.checked })}
            />
            {label}
          </label>
        ))}
        <button
          className="text-button"
          onClick={() => {
            resetHealth();
            setReset(true);
          }}
        >
          {reset ? '已重置评分' : '重置评分'}
        </button>
      </div>
      {enabled && sources.length > 0 && (
        <details>
          <summary>
            公共目录 · 额外 {sources.filter((s) => s.kind === 'cms').length} 个点播源，
            {sources.filter((s) => s.kind === 'live').length} 个直播源
          </summary>
          {sources.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={(e) =>
                  update({
                    excludedPublic: e.target.checked
                      ? excluded.filter((id) => id !== s.id)
                      : [...excluded, s.id],
                  })
                }
              />
              {s.name}
              <small>
                {new URL(s.url).hostname} · 本地评分 {score(s)}
              </small>
            </label>
          ))}
        </details>
      )}
    </section>
  );
}
