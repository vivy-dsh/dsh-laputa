window.__ModuleLoader__.load({
  id: 'dsh-laputa',
  factory: (require) => {
    const React = require('react')
    const { createElement: h, useCallback, useEffect, useRef, useState } = React
    const API = '/dsh-laputa/api'
    const FILES = [
      'MISSION.MD', 'IDENTITY.MD', 'RELATIONSHIP.MD', 'REDLINE.MD', 'DREAM.MD', 'DARK.MD',
    ]
    const CORE = ['IDENTITY.MD', 'MISSION.MD']
    const PANEL_CSS = `
      .laputa-panel{--lp-line:var(--dsw-alias-border-l2,rgba(127,127,127,.24));--lp-line-strong:var(--dsw-alias-border-l3,rgba(127,127,127,.4));--lp-brand:var(--dsw-alias-brand-primary,#2f6fed);--lp-ok:var(--dsw-alias-state-success-primary,#1a7f4b);--lp-warn:var(--dsw-alias-state-warn-primary,#a86a00);--lp-bad:var(--dsw-alias-state-error-primary,#c43b3b);--lp-fg:var(--dsw-alias-label-primary,#1f2329);--lp-fg2:var(--dsw-alias-label-secondary,rgba(0,0,0,.64));--lp-fg3:var(--dsw-alias-label-tertiary,rgba(0,0,0,.46));--lp-bg:var(--dsw-alias-bg-base,#fff);--lp-bg1:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.04));--lp-bg2:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));height:100%;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;background:var(--lp-bg);color:var(--lp-fg);font:13.5px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
      .laputa-panel *{box-sizing:border-box}
      .laputa-panel h1,.laputa-panel h2,.laputa-panel h3,.laputa-panel p{margin:0}
      .lp-head{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:18px;padding:15px 22px 13px;border-bottom:1px solid var(--lp-line);background:linear-gradient(135deg,color-mix(in srgb,var(--lp-brand) 10%,transparent),color-mix(in srgb,var(--lp-brand) 5%,transparent) 58%,transparent)}
      .lp-kicker{margin:0 0 2px;font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--lp-fg3)}
      .lp-head h1{font-size:19px;font-weight:660;letter-spacing:.01em}
      .lp-sub{margin-top:3px;font-size:12px;color:var(--lp-fg2);max-width:660px}
      .lp-dots{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px 12px;padding-top:2px;max-width:52%}
      .lp-dot{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--lp-fg2);white-space:nowrap}
      .lp-dot::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--lp-fg3);box-shadow:0 0 0 3px rgba(127,127,127,.12);flex:none}
      .lp-dot.ok::before{background:var(--lp-ok);box-shadow:0 0 0 3px rgba(26,127,75,.16)}
      .lp-dot.warn::before{background:var(--lp-warn);box-shadow:0 0 0 3px rgba(168,106,0,.16)}
      .lp-dot.bad::before{background:var(--lp-bad);box-shadow:0 0 0 3px rgba(196,59,59,.16)}
      .lp-alerts{flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 22px 0}
      .lp-alerts:empty{display:none}
      .lp-alert{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8px 11px;border-radius:9px;border:1px solid var(--lp-line-strong);background:var(--lp-bg2);font-size:12px;color:var(--lp-fg2)}
      .lp-alert.danger{border-color:rgba(196,59,59,.35);background:rgba(196,59,59,.08);color:var(--lp-bad)}
      .lp-alert.warn{border-color:rgba(168,106,0,.35);background:rgba(168,106,0,.08);color:var(--lp-warn)}
      .lp-tabs{flex:none;display:flex;gap:2px;padding:0 14px;margin-top:8px;border-bottom:1px solid var(--lp-line);background:var(--lp-bg1)}
      .lp-tab{flex:none;appearance:none;background:none;border:0;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;margin:0;padding:9px 12px 7px;font:inherit;font-size:12.5px;font-weight:500;color:var(--lp-fg2);cursor:pointer}
      .lp-tab:hover{background:rgba(127,127,127,.08);color:var(--lp-fg)}
      .lp-tab.on{color:var(--lp-brand);border-bottom-color:var(--lp-brand);font-weight:650}
      .lp-tab:focus-visible{outline:2px solid var(--lp-brand);outline-offset:-2px}
      .lp-body{flex:1;min-height:0;overflow:auto;padding:14px 20px 26px;scrollbar-gutter:stable}
      .lp-stack{display:flex;flex-direction:column;gap:13px;width:100%;max-width:1060px;margin:0 auto}
      .lp-card{padding:13px 15px 15px;border:1px solid var(--lp-line);border-radius:12px;background:var(--lp-bg1);box-shadow:0 1px 2px rgba(16,24,40,.04);min-width:0}
      .lp-card-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:660;margin-bottom:8px}
      .lp-card-body{display:flex;flex-direction:column;gap:8px;min-width:0}
      .lp-row{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;font-size:12.5px}
      .lp-row>span:first-child{color:var(--lp-fg3)}
      .lp-row>span:last-child{word-break:break-all}
      .lp-note{font-size:12px;color:var(--lp-fg2)}
      .lp-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px}
      .lp-empty{padding:12px 0;font-size:12px;color:var(--lp-fg3)}
      .lp-pending{display:flex;flex-wrap:wrap;gap:6px}
      .lp-chip{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;border:1px solid rgba(168,106,0,.35);background:rgba(168,106,0,.08);color:var(--lp-warn);font-size:11px}
      .lp-questions{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--lp-fg2)}
      .lp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
      .lp-btn{appearance:none;border:1px solid var(--lp-line-strong);border-radius:8px;background:var(--lp-bg);color:var(--lp-fg);font:inherit;font-size:12.5px;font-weight:550;padding:6px 12px;cursor:pointer}
      .lp-btn:hover{background:var(--lp-bg2)}
      .lp-btn:focus-visible{outline:2px solid var(--lp-brand);outline-offset:1px}
      .lp-btn.primary{border-color:var(--lp-brand);background:var(--lp-brand);color:#fff}
      .lp-btn.primary:hover{filter:brightness(1.06)}
      .lp-btn:disabled{opacity:.55;cursor:default}
      .lp-btn.quiet{border-color:transparent;background:transparent;color:var(--lp-fg2);padding:2px 6px}
      .lp-files{display:grid;grid-template-columns:220px minmax(0,1fr);gap:14px;min-height:420px}
      .lp-file-list{display:flex;flex-direction:column;gap:6px;min-width:0}
      .lp-file{appearance:none;width:100%;text-align:left;border:1px solid var(--lp-line);border-radius:9px;background:var(--lp-bg);color:var(--lp-fg);font:inherit;padding:8px 10px;cursor:pointer}
      .lp-file:hover{background:var(--lp-bg2)}
      .lp-file.on{border-color:var(--lp-brand);background:color-mix(in srgb,var(--lp-brand) 7%,transparent)}
      .lp-file:focus-visible{outline:2px solid var(--lp-brand);outline-offset:1px}
      .lp-file-name{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:600}
      .lp-file-meta{margin-top:2px;font-size:11px;color:var(--lp-fg3)}
      .lp-badge{display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:600;background:rgba(168,106,0,.1);color:var(--lp-warn);white-space:nowrap}
      .lp-editor{display:flex;flex-direction:column;gap:9px;min-width:0}
      .lp-editor-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
      .lp-editor-title{font-size:13.5px;font-weight:660}
      .lp-editor-meta{font-size:11px;color:var(--lp-fg3);white-space:nowrap}
      .lp-dirty{color:var(--lp-warn);font-weight:600}
      .lp-textarea{width:100%;min-height:330px;resize:vertical;border:1px solid var(--lp-line-strong);border-radius:10px;background:var(--lp-bg);color:var(--lp-fg);font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding:12px 13px;outline:none}
      .lp-textarea:focus{border-color:var(--lp-brand);box-shadow:0 0 0 3px color-mix(in srgb,var(--lp-brand) 14%,transparent)}
      .lp-textarea[readonly]{opacity:.7}
      .lp-inline-error{font-size:12px;color:var(--lp-bad);display:flex;align-items:center;justify-content:space-between;gap:10px}
      .lp-toast{position:sticky;bottom:0;margin-top:10px;align-self:center;padding:7px 14px;border-radius:999px;background:var(--lp-fg);color:var(--lp-bg);font-size:12px;box-shadow:0 6px 20px rgba(16,24,40,.18)}
      .lp-history{display:flex;flex-direction:column;gap:6px}
      .lp-history-row{display:grid;grid-template-columns:58px minmax(0,1fr) auto auto;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--lp-line);border-radius:9px;background:var(--lp-bg);color:var(--lp-fg);font:inherit;padding:7px 10px;cursor:pointer}
      .lp-history-row:hover{background:var(--lp-bg2)}
      .lp-history-row.on{border-color:var(--lp-brand);background:color-mix(in srgb,var(--lp-brand) 7%,transparent)}
      .lp-history-row:focus-visible{outline:2px solid var(--lp-brand);outline-offset:1px}
      .lp-history-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;font-weight:650}
      .lp-history-source{font-size:12.5px;color:var(--lp-fg2);min-width:0}
      .lp-history-time{font-size:11px;color:var(--lp-fg3);white-space:nowrap}
      .lp-diff-direction{margin:2px 0 10px;font-size:12.5px;color:var(--lp-fg2)}
      .lp-diff{display:flex;flex-direction:column;gap:9px}
      .lp-diff-file{border:1px solid var(--lp-line);border-radius:9px;background:var(--lp-bg);overflow:hidden}
      .lp-diff-file-head{display:flex;align-items:center;gap:10px;padding:7px 10px;border-bottom:1px solid var(--lp-line);background:var(--lp-bg1)}
      .lp-diff-file-name{font-size:12.5px;font-weight:600;flex:1;min-width:0;word-break:break-all}
      .lp-diff-stat{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--lp-fg2);white-space:nowrap}
      .lp-diff-none{font-size:11.5px;color:var(--lp-fg3);white-space:nowrap}
      .lp-diff-hunks{display:flex;flex-direction:column}
      .lp-hunk{border-top:1px dashed var(--lp-line)}
      .lp-hunk:first-child{border-top:0}
      .lp-hunk-head{padding:4px 10px;font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--lp-fg3);background:var(--lp-bg1)}
      .lp-diff-line{display:flex;gap:8px;padding:1px 10px;font:11.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word}
      .lp-diff-line.same{color:var(--lp-fg2)}
      .lp-diff-line.add{background:rgba(26,127,75,.1);color:var(--lp-ok)}
      .lp-diff-line.remove{background:rgba(196,59,59,.1);color:var(--lp-bad)}
      .lp-diff-marker{flex:none;width:8px;text-align:center;opacity:.75}
      /* 人格进化提案：一行一条候选，标题是它改的文件，正文是一句理由 */
      .lp-agenda{display:flex;flex-direction:column;gap:6px;margin-top:8px}
      .lp-cand-row{grid-template-columns:170px minmax(0,1fr) auto auto;font-size:12.5px}
      .lp-cand-file{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;color:var(--lp-fg2);word-break:break-all}
      .lp-cand-summary{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lp-chips{display:inline-flex;align-items:center;gap:6px}
      .lp-chip.ok{border-color:rgba(26,127,75,.35);background:rgba(26,127,75,.08);color:var(--lp-ok)}
      .lp-chip.bad{border-color:rgba(196,59,59,.35);background:rgba(196,59,59,.08);color:var(--lp-bad)}
      .lp-quote{margin:2px 0 8px;padding:9px 11px;border-left:3px solid var(--lp-brand);border-radius:0 8px 8px 0;background:var(--lp-bg1);font-size:12.5px;color:var(--lp-fg);white-space:pre-wrap;word-break:break-word}
      .lp-quote-label{display:block;margin-bottom:3px;font-size:11px;color:var(--lp-fg3)}
      .lp-pane{margin:0 0 8px;padding:9px 11px;border:1px solid var(--lp-line);border-radius:8px;background:var(--lp-bg2);font:11.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;max-height:280px;overflow:auto}
      .lp-evidence{margin:4px 0 10px;padding-left:18px;display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:var(--lp-fg3)}
      .lp-btn.danger{border-color:rgba(196,59,59,.42);background:rgba(196,59,59,.07);color:var(--lp-bad)}
      .lp-btn.danger:hover{background:rgba(196,59,59,.14)}
      .lp-detail-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      @media (max-width:760px){.lp-files{grid-template-columns:1fr}.lp-file-list{flex-direction:row;overflow-x:auto;padding-bottom:4px}.lp-file{min-width:180px}.lp-dots{max-width:100%}.lp-head{flex-direction:column;gap:8px}.lp-history-row{grid-template-columns:58px minmax(0,1fr) auto}.lp-history-time{display:none}}
    `

    async function api(path, options) {
      const request = { cache: 'no-store', ...options }
      if (options !== undefined && options.body !== undefined) {
        request.headers = { 'content-type': 'application/json' }
      }
      const response = await fetch(API + path, request)
      let data
      try {
        data = await response.json()
      } catch {
        throw Object.assign(new Error(`HTTP ${response.status}`), { code: 'HTTP_ERROR' })
      }
      if (!response.ok || data.ok === false) {
        throw Object.assign(new Error(data.error || `HTTP ${response.status}`), {
          code: data.code, hint: data.hint, status: response.status,
        })
      }
      return data
    }

    function byteLength(text) {
      try {
        return new TextEncoder().encode(text).length
      } catch {
        return text.length
      }
    }

    function formatBytes(value) {
      return value < 1024 ? `${value} B` : `${(value / 1024).toFixed(1)} KiB`
    }

    function nonBlankCount(snapshot) {
      if (snapshot === null) return 0
      return FILES.filter(name => {
        const detail = snapshot.fileDetails?.[name]
        return detail !== undefined && detail.blank === false
      }).length
    }

    function Icon({ size = 20 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': true,
      },
        h('circle', { cx: 12, cy: 8, r: 4 }),
        h('path', { d: 'M4.5 20a7.5 7.5 0 0 1 15 0' }),
      )
    }

    /** Proposal states, as a person reads them. */
    const CANDIDATE_STATUS = { pending: '待审阅', approved: '已发布', rejected: '已拒绝' }

    /** When a proposal was staged. Records written before the field existed say so instead of "—". */
    function fmtWhen(value) {
      const at = Date.parse(value ?? '')
      if (!Number.isFinite(at)) return '时间未知'
      return new Date(at).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    }

    /** An evidence id is a 64-hex digest: show both ends, not the middle. */
    function shortEvent(id) {
      const text = String(id ?? '')
      const match = /^event:([a-f0-9]{6})[a-f0-9]*([a-f0-9]{4})$/.exec(text)
      return match ? `event:${match[1]}…${match[2]}` : text.slice(0, 24)
    }

    /**
     * Line-level diff for a set of persona files — the same classes the 版本 view uses, so a proposal
     * and a revision read the same way, and both go through CSS instead of inline styles.
     * A plain helper rather than a component: it renders inside its caller's tree.
     */
    function diffFiles(files, { onlyChanged = true, empty = '没有可显示的差异。' } = {}) {
      const shown = (files ?? []).filter(file => !onlyChanged || file.changed === true)
      if (!shown.length) return h('p', { className: 'lp-empty' }, empty)
      return h('div', { className: 'lp-diff' }, ...shown.map(file => h('div', { className: 'lp-diff-file', key: file.name },
        h('div', { className: 'lp-diff-file-head' },
          h('span', { className: 'lp-diff-file-name' }, file.name),
          file.changed
            ? h('span', { className: 'lp-diff-stat' }, `+${file.added} -${file.removed}`)
            : h('span', { className: 'lp-diff-none' }, '无变化'),
          file.truncated ? h('span', { className: 'lp-badge' }, '整文件已变化（超出差异上限）') : null),
        file.changed && file.hunks.length > 0
          ? h('div', { className: 'lp-diff-hunks' }, ...file.hunks.map((hunk, hunkIndex) =>
            h('div', { className: 'lp-hunk', key: hunkIndex },
              h('div', { className: 'lp-hunk-head' }, `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`),
              ...hunk.lines.map((line, lineIndex) => h('div', { key: lineIndex, className: `lp-diff-line ${line.kind}` },
                h('span', { className: 'lp-diff-marker' }, line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '),
                line.text)))))
          : null)))
    }

    /**
     * The replay verdict for one proposal, in words. `reviewedAgainst` is the revision the diff is
     * computed from, so a proposal made on an older revision shows what merging it does — not the
     * deletion-looking diff of comparing stale bytes against a newer file.
     */
    function mergeNote(detail) {
      if (detail.status !== 'pending' || detail.rebased === undefined) return null
      const rebased = detail.rebased ?? []
      const merged = detail.merged ?? []
      const conflict = detail.conflict ?? []
      if (conflict.length > 0) {
        return h('p', { role: 'alert', className: 'lp-inline-error' },
          `${conflict.join('、')} 与 r${detail.reviewedAgainst} 里你已经改过的行重叠。批准会被拒绝：请按当前版本重新生成这条提案，或先回退你的改动。`)
      }
      if (rebased.length === 0) return null
      const mergedText = merged.length > 0
        ? `（${merged.join('、')} 会保留你后来的行）`
        : ''
      return h('p', { className: 'lp-note' },
        `基于 r${detail.baseRevision}，将以 r${detail.reviewedAgainst} 为底合并${mergedText}；下面是合并后的结果，不是原始提案。`)
    }

    function PersonaCandidates() {
      const [items, setItems] = useState(null)
      const [detail, setDetail] = useState(null)
      const [openId, setOpenId] = useState('')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [confirmed, setConfirmed] = useState(false)
      const refresh = async () => {
        setBusy(true); setError('')
        try { setItems((await api('/candidates')).candidates) }
        catch (err) { setError(err.message) }
        finally { setBusy(false) }
      }
      useEffect(() => { void refresh() }, [])
      const select = async item => {
        setBusy(true); setError(''); setConfirmed(false); setOpenId(item.candidateId)
        try { setDetail((await api(`/candidate?id=${encodeURIComponent(item.candidateId)}`)).candidate) }
        catch (err) { setError(err.message) }
        finally { setBusy(false) }
      }
      const decide = async action => {
        setBusy(true); setError(''); setNotice('')
        try {
          const result = await api('/candidate/decide', { method: 'POST', body: JSON.stringify({
            candidateId: detail.candidateId, candidateDigest: detail.candidateDigest, action, confirm: true,
          }) })
          setDetail({ ...detail, ...result.candidate }); setConfirmed(false)
          setItems(items.map(item => item.candidateId === detail.candidateId ? result.candidate : item))
          if (action === 'approve' && result.candidate.draftSynced === false) {
            // "You have unsaved edits" was the wrong diagnosis: the draft is *behind* the approved
            // content, and rolling it back deletes what was just approved. Say what actually happened.
            setNotice('已发布为新的 revision，但草稿没能自动跟上（里面有与本次改动重叠的人工编辑）。请先在「版本 → 当前」里看一眼草稿差异再发布；不要用回滚来「同步」，那会删掉刚批准的句子。')
          }
        } catch (err) {
          setError(err.code === 'DRAFT_STALE'
            ? `${err.message}。请用「版本 → 回滚」恢复当前版本，或重新编辑草稿后再发布。`
            : err.code === 'FILE_CHANGED'
              ? `${err.message}。草稿里有未发布的改动，先处理草稿再回来批准；这条提案本身不需要重新生成。`
              : err.message)
        }
        finally { setBusy(false) }
      }
      const changed = (detail?.changedFiles ?? []).filter(Boolean)
      return h('div', { className: 'lp-stack' },
        h('section', { className: 'lp-card' },
          h('div', { className: 'lp-card-title' },
            items === null ? '人格进化提案' : `人格进化提案 · ${items.filter(item => item.status === 'pending').length} 条待批`,
            h('button', { className: 'lp-btn', disabled: busy, onClick: refresh }, '刷新')),
          h('p', { className: 'lp-note' }, '一条提案只改一份人格文件。批准即发布为新的 revision；若草稿里有人工编辑，会保留你的修改并提示。已有会话继续使用原版本。'),
          error ? h('p', { role: 'alert', className: 'lp-inline-error' }, error) : null,
          notice ? h('p', { role: 'status', className: 'lp-note' }, notice) : null,
          items === null ? h('p', null, '正在加载…')
            : items.length === 0 ? h('p', { className: 'lp-empty' }, '暂无人格提案。做梦产出的人格提案会出现在这里；技能候选在进化面板审批。')
              : h('div', { className: 'lp-agenda' }, items.map(item => h('button', {
                key: item.candidateId,
                type: 'button',
                className: `lp-history-row lp-cand-row${openId === item.candidateId ? ' on' : ''}`,
                disabled: busy,
                onClick: () => select(item),
              },
              h('span', { className: 'lp-cand-file' }, (item.changedFiles ?? []).join('、') || '—'),
              h('span', { className: 'lp-cand-summary' }, item.summary),
              h('span', { className: 'lp-note' }, fmtWhen(item.createdAt)),
              h('span', { className: `lp-chip${item.status === 'approved' ? ' ok' : item.status === 'rejected' ? ' bad' : ''}` },
                CANDIDATE_STATUS[item.status] ?? item.status))))),
        detail ? h('section', { className: 'lp-card' },
          h('div', { className: 'lp-card-title lp-detail-head' },
            h('span', null, changed.length ? changed.join('、') : '人格提案'),
            h('span', { className: 'lp-chips' },
              h('span', { className: 'lp-note' }, `基于 r${detail.baseRevision} · ${fmtWhen(detail.createdAt)}`),
              h('span', { className: `lp-chip${detail.status === 'approved' ? ' ok' : detail.status === 'rejected' ? ' bad' : ''}` },
                CANDIDATE_STATUS[detail.status] ?? detail.status))),
          // What approving would actually do to today's files. Saying it plainly is what keeps an
          // appended line from being read as one the proposal deletes.
          mergeNote(detail),
          // His own words first: the rewrite is only justified by them.
          detail.quote
            ? h('blockquote', { className: 'lp-quote' },
              h('span', { className: 'lp-quote-label' }, '他说的原话'), detail.quote)
            : null,
          h('p', { className: 'lp-note' }, detail.summary),
          h('details', null, h('summary', null, `证据 ${detail.evidenceIds.length} 条（做梦时读到的原话）`),
            h('ul', { className: 'lp-evidence' },
              ...detail.evidenceIds.slice(0, 60).map(id => h('li', { key: id, className: 'lp-mono' }, shortEvent(id))),
              detail.evidenceIds.length > 60 ? h('li', null, `…另有 ${detail.evidenceIds.length - 60} 条`) : null)),
          diffFiles(detail.diff?.files, { empty: '这条提案与当前人格没有差异。' }),
          h('details', null, h('summary', null, '完整原文与候选内容'),
            ...(detail.diff?.files ?? []).filter(file => file.changed).map(file => h('div', { key: file.name },
              h('h4', null, file.name),
              h('h5', null, '原文'), h('pre', { className: 'lp-pane' }, detail.baseFiles[file.name]),
              h('h5', null, '候选内容'), h('pre', { className: 'lp-pane' }, detail.files[file.name])))),
          detail.status === 'pending' ? h('div', { className: 'lp-actions' },
            h('label', null, h('input', { type: 'checkbox', checked: confirmed, disabled: busy, onChange: e => setConfirmed(e.target.checked) }), '我已审阅来源和差异，确认此决定'),
            h('button', { className: 'lp-btn primary', disabled: busy || !confirmed, onClick: () => decide('approve') }, '批准并发布'),
            h('button', { className: 'lp-btn danger', disabled: busy || !confirmed, onClick: () => decide('reject') }, '拒绝提案'))
            : h('p', null, detail.status === 'approved' ? `已发布 r${detail.ownerRef?.revision}` : '已拒绝，未修改人格')) : null)
    }

    function LaputaPanel() {
      const [tab, setTab] = useState('overview')
      const [snapshot, setSnapshot] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState(false)
      const [selected, setSelected] = useState('IDENTITY.MD')
      const [editor, setEditor] = useState({
        name: '', content: '', loaded: '', digest: '', exists: false,
        loading: false, saving: false, error: '', conflict: false,
      })
      const [history, setHistory] = useState(null)
      const [historyError, setHistoryError] = useState('')
      const [historyLoading, setHistoryLoading] = useState(false)
      const [selectedRevision, setSelectedRevision] = useState(null)
      const [revisionView, setRevisionView] = useState(null)
      const [revisionError, setRevisionError] = useState('')
      const [rollbackBusy, setRollbackBusy] = useState(false)
      const noticeTimer = useRef()
      const revisionSeq = useRef(0)

      const flash = useCallback(message => {
        setNotice(message)
        if (noticeTimer.current !== undefined) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(''), 3200)
      }, [])

      const refresh = useCallback(async () => {
        setBusy(true)
        try {
          const data = await api('/status')
          setSnapshot(data)
          setError('')
          return data
        } catch (failure) {
          setError(failure.message)
          return null
        } finally {
          setBusy(false)
        }
      }, [])

      useEffect(() => { void refresh() }, [refresh])

      const openFile = useCallback(async name => {
        setSelected(name)
        setEditor(previous => ({
          ...previous, name, loading: true, saving: false, error: '', conflict: false,
        }))
        try {
          const data = await api(`/file?name=${encodeURIComponent(name)}`)
          setEditor({
            name,
            content: data.content,
            loaded: data.content,
            digest: data.digest,
            exists: data.exists,
            loading: false,
            saving: false,
            error: '',
            conflict: false,
          })
        } catch (failure) {
          setEditor(previous => ({
            ...previous, name, loading: false, saving: false,
            error: failure.message, conflict: false,
          }))
        }
      }, [])

      useEffect(() => {
        if (tab === 'files' && editor.name === '') void openFile(selected)
      }, [tab, editor.name, openFile, selected])

      const reload = useCallback(async () => {
        setBusy(true)
        try {
          const data = await api('/reload', { method: 'POST' })
          setSnapshot(data)
          setError('')
          flash('已重新读取人格文件')
        } catch (failure) {
          setError(failure.message)
        } finally {
          setBusy(false)
        }
      }, [flash])

      const dirty = editor.content !== editor.loaded

      const save = useCallback(async () => {
        if (editor.saving || editor.loading || editor.name === '' || !dirty) return
        const clearingCore = CORE.includes(editor.name)
          && editor.content.trim() === ''
          && editor.loaded.trim() !== ''
        if (clearingCore && !window.confirm('保存后人格将回到未初始化状态，对话会重新进入引导。继续？')) return
        setEditor(previous => ({ ...previous, saving: true, error: '', conflict: false }))
        try {
          const data = await api('/file', {
            method: 'POST',
            body: JSON.stringify({
              name: editor.name,
              content: editor.content,
              expectedDigest: editor.digest,
            }),
          })
          setEditor(previous => ({
            ...previous,
            loaded: previous.content,
            digest: data.digest,
            exists: true,
            saving: false,
            error: '',
            conflict: false,
          }))
          const status = data.status
          if (status !== undefined && status.stateDirectory !== undefined && status.stateDirectory !== null) {
            flash(`${editor.name} 已保存草稿；发布后生效`)
          } else if (status !== undefined && status.initialized === false) {
            const pendingFiles = status.pendingFiles || []
            flash(pendingFiles.length === 0 ? '已保存' : `已保存；还需填写 ${pendingFiles.join('、')}`)
          } else {
            flash(`${editor.name} 已保存；下一轮对话生效`)
          }
          await refresh()
        } catch (failure) {
          const conflict = failure.code === 'FILE_CHANGED'
          setEditor(previous => ({
            ...previous,
            saving: false,
            conflict,
            error: conflict
              ? '文件已被其他方式修改。请重新加载后再保存。'
              : failure.message,
          }))
        }
      }, [dirty, editor, flash, refresh])

      const revert = useCallback(() => {
        setEditor(previous => ({
          ...previous, content: previous.loaded, error: '', conflict: false,
        }))
      }, [])

      const status = snapshot?.status
      const enabled = status?.enabled === true
      const initialized = status?.initialized === true
      const hasStore = status?.stateDirectory !== undefined && status?.stateDirectory !== null
      const revisionPending = status?.revisionPending === true
      const draftInitialized = status?.draftInitialized ?? initialized
      const pending = (hasStore ? status?.draftPendingFiles : status?.pendingFiles) || []

      const publish = useCallback(async () => {
        if (busy || status === undefined || status.revisionPending !== true) return
        setBusy(true)
        try {
          const data = await api('/publish', {
            method: 'POST',
            body: JSON.stringify({
              expectedBaseRevision: status.revision ?? null,
              expectedDraftDigest: status.draftDigest ?? '',
            }),
          })
          setSnapshot(data)
          setError('')
          flash(`已发布 r${data.revision}；新会话生效`)
        } catch (failure) {
          await refresh()
          if (failure.code === 'REVISION_CONFLICT') setError('版本已在其他位置变化，请刷新状态后再发布。')
          else if (failure.code === 'DRAFT_STALE') setError(`${failure.message}。草稿里的这个文件停在旧版本，直接发布会把它变回旧样子；请先看差异再决定。`)
          else setError(failure.message)
        } finally {
          setBusy(false)
        }
      }, [busy, flash, refresh, status])

      const loadHistory = useCallback(async () => {
        setHistoryLoading(true)
        try {
          const data = await api('/revisions')
          setHistory(data)
          setHistoryError('')
          return data
        } catch (failure) {
          setHistoryError(failure.message)
          return null
        } finally {
          setHistoryLoading(false)
        }
      }, [])

      const openRevision = useCallback(async revision => {
        revisionSeq.current += 1
        const seq = revisionSeq.current
        setSelectedRevision(revision)
        setRevisionError('')
        try {
          const data = await api(`/revision?revision=${revision}`)
          if (revisionSeq.current !== seq) return null
          setRevisionView(data)
          return data
        } catch (failure) {
          if (revisionSeq.current !== seq) return null
          setRevisionView(null)
          setRevisionError(failure.message)
          if (failure.status === 404) {
            setSelectedRevision(null)
            await loadHistory()
          }
          return null
        }
      }, [loadHistory])

      const rollback = useCallback(async target => {
        if (rollbackBusy || status === undefined) return
        const message = status.revisionPending === true
          ? `回滚会把草稿覆盖为 r${target} 的内容，未发布的修改将丢失。继续？`
          : `回滚会创建新版本并恢复 r${target} 的内容。继续？`
        if (!window.confirm(message)) return
        setRollbackBusy(true)
        try {
          const data = await api('/rollback', {
            method: 'POST',
            body: JSON.stringify({
              targetRevision: target,
              expectedBaseRevision: status.revision ?? null,
              expectedDraftDigest: status.draftDigest ?? '',
            }),
          })
          setSnapshot(data)
          setError('')
          flash(data.published === true
            ? `已回滚到 r${target}，生成 r${data.revision}；新会话生效`
            : '目标版本与当前内容一致，未生成新版本')
          await loadHistory()
          if (typeof data.revision === 'number') await openRevision(data.revision)
        } catch (failure) {
          if (failure.code === 'REVISION_CONFLICT') {
            await refresh()
            await loadHistory()
            setError('版本已在其他位置变化，请刷新后再回滚。')
          } else {
            setRevisionError(failure.message)
            if (failure.status === 404) await loadHistory()
          }
        } finally {
          setRollbackBusy(false)
        }
      }, [flash, loadHistory, openRevision, refresh, rollbackBusy, status])

      const dots = [
        h('span', { key: 'enabled', className: `lp-dot ${enabled ? 'ok' : 'warn'}` }, enabled ? '注入已启用' : '未启用'),
        h('span', { key: 'init', className: `lp-dot ${initialized ? 'ok' : 'warn'}` }, initialized ? '已初始化' : '未初始化'),
        h('span', { key: 'files', className: 'lp-dot' }, `${nonBlankCount(snapshot)} / 6 文件`),
        h('span', { key: 'chars', className: 'lp-dot' }, `${status?.chars ?? 0} 字符`),
      ]

      const tabs = hasStore
        ? [['overview', '概览'], ['files', '文件'], ['history', '版本'], ['candidates', '进化提案']]
        : [['overview', '概览'], ['files', '文件']]

      const tabbar = h('div', { className: 'lp-tabs', role: 'tablist', 'aria-label': '人格面板导航' },
        tabs.map(([key, label]) =>
          h('button', {
            key,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === key,
            className: `lp-tab ${tab === key ? 'on' : ''}`,
            onClick: () => {
              setTab(key)
              if (key === 'history') return loadHistory()
              return undefined
            },
          }, label)))

      const overview = () => {
        const current = h('section', { className: 'lp-card', key: 'current' },
          h('div', { className: 'lp-card-title' }, '当前人格'),
          h('div', { className: 'lp-card-body' },
            h('div', { className: 'lp-row' }, h('span', null, 'personaId'), h('span', { className: 'lp-mono' }, status?.personaId ?? '—')),
            h('div', { className: 'lp-row' }, h('span', null, '目录'), h('span', { className: 'lp-mono' }, status?.directory ?? '—')),
            h('div', { className: 'lp-row' }, h('span', null, '来源'), h('span', null, status?.customSource ? 'sourceDir' : '$DSH_HOME/laputa')),
            hasStore
              ? h('div', { className: 'lp-row' },
                h('span', null, '版本'),
                h('span', { className: 'lp-mono' },
                  status.revision === null
                    ? '未发布'
                    : `r${status.revision} · 共 ${status.revisionCount ?? 0} 个`))
              : null,
            hasStore
              ? h('div', { className: 'lp-row' },
                h('span', null, '保留策略'),
                h('span', null, status.revisionRetention > 0
                  ? `保留最近 ${status.revisionRetention} 个版本`
                  : '保留全部版本'))
              : null,
            hasStore
              ? h('div', { className: 'lp-row' },
                h('span', null, '草稿'),
                h('span', null, revisionPending ? '有未发布修改' : '已同步'))
              : null,
            h('div', { className: 'lp-row' }, h('span', null, '指纹'), h('span', { className: 'lp-mono' }, status === undefined || status.fingerprint === '' ? '—' : status.fingerprint.slice(0, 12))),
            h('div', { className: 'lp-row' }, h('span', null, '最近读取'), h('span', null, status?.lastLoadedAt ?? '—')),
            h('div', { className: 'lp-actions' },
              hasStore
                ? h('button', {
                  type: 'button',
                  className: 'lp-btn primary',
                  disabled: busy || !revisionPending,
                  onClick: publish,
                }, busy ? '处理中…' : '发布草稿')
                : null,
              h('button', { type: 'button', className: 'lp-btn', disabled: busy, onClick: reload }, busy ? '读取中…' : '重新读取'))))

        const initBody = []
        if (status === undefined) {
          initBody.push(h('p', { className: 'lp-empty', key: 'empty' }, '尚未读取到人格状态。'))
        } else if (!enabled) {
          initBody.push(h('p', { className: 'lp-note', key: 'disabled' }, '插件当前未启用：内容仍可编辑，但保存后不会注入提示词。可在设置 → 人格与语气中重新启用；切换人格使用 npm run setup:laputa。'))
        }
        if (status !== undefined && initialized) {
          initBody.push(h('p', { className: 'lp-note', key: 'ok' }, hasStore
            ? `${nonBlankCount(snapshot)} / 6 文件非空；保存写入草稿，发布后对新会话生效。`
            : `${nonBlankCount(snapshot)} / 6 文件非空；保存后下一轮对话生效。`))
        } else if (status !== undefined && draftInitialized) {
          initBody.push(h('p', { className: 'lp-note', key: 'draft-ready' }, hasStore
            ? '草稿已填写；发布后对新会话生效。'
            : '草稿已填写。'))
        } else if (status !== undefined) {
          initBody.push(h('div', { className: 'lp-pending', key: 'pending' },
            (pending.length > 0 ? pending : ['IDENTITY.MD', 'MISSION.MD']).map(name =>
              h('span', { className: 'lp-chip', key: name }, name))))
          initBody.push(h('ol', { className: 'lp-questions', key: 'questions' },
            h('li', null, '我是谁？（IDENTITY：可以是名字，也可以是名字之外的身份、语气、价值观）'),
            h('li', null, '我的使命是什么？（MISSION）')))
          initBody.push(h('p', { className: 'lp-note', key: 'advanced' }, '也可以补充 RELATIONSHIP（如何相处）与 REDLINE（硬边界）；DREAM / DARK 由 agent 在对话中生成。'))
          initBody.push(h('div', { className: 'lp-actions', key: 'go' },
            h('button', {
              type: 'button',
              className: 'lp-btn primary',
              onClick: () => {
                const first = pending.find(name => CORE.includes(name)) ?? 'IDENTITY.MD'
                setTab('files')
                void openFile(first)
              },
            }, '去填写')))
        }
        const init = h('section', { className: 'lp-card', key: 'init' },
          h('div', { className: 'lp-card-title' }, '初始化状态',
            h('span', { className: `lp-dot ${initialized ? 'ok' : 'warn'}` }, initialized ? '已初始化' : '未初始化')),
          h('div', { className: 'lp-card-body' }, ...initBody))

        const health = h('section', { className: 'lp-card', key: 'health' },
          h('div', { className: 'lp-card-title' }, '错误与变更'),
          h('div', { className: 'lp-card-body' },
            status?.lastError !== undefined
              ? h('p', { className: 'lp-inline-error' }, status.lastError)
              : h('p', { className: 'lp-mono' }, '未记录错误'),
            status?.pendingChanges === true
              ? h('p', { className: 'lp-note' }, hasStore
                ? '草稿有未发布修改；发布后对新会话生效。'
                : '磁盘上的人格文件已变化，下一轮对话会自动重新读取。')
              : h('p', { className: 'lp-note' }, hasStore
                ? '草稿与当前版本一致。'
                : '缓存与磁盘一致。'),
            h('p', { className: 'lp-note' }, hasStore
              ? '保存只改草稿；发布不会改变正在运行的会话。'
              : '写入只会替换单个已知文件；启用状态仍由 profile 控制。')))

        return h('div', { className: 'lp-stack' }, current, init, health)
      }

      const files = () => {
        const list = h('div', { className: 'lp-file-list', role: 'list' },
          FILES.map(name => {
            const detail = snapshot?.fileDetails?.[name]
            const isPending = pending.includes(name) || detail?.blank === true
            return h('button', {
              key: name,
              type: 'button',
              role: 'listitem',
              className: `lp-file ${selected === name ? 'on' : ''}`,
              onClick: () => { void openFile(name) },
            },
              h('span', { className: 'lp-file-name' },
                h('span', null, name),
                isPending ? h('span', { className: 'lp-badge' }, '待填写') : null),
              h('span', { className: 'lp-file-meta' },
                detail === undefined ? '未读取' : `${detail.exists ? formatBytes(detail.bytes) : '缺失'}${detail.blank ? ' · 空白' : ''}`))
          }))

        const coreWarning = CORE.includes(editor.name)
          ? h('p', { className: 'lp-note' }, '清空此文件会让人格回到未初始化状态。')
          : null

        const editorView = h('div', { className: 'lp-editor' },
          h('div', { className: 'lp-editor-head' },
            h('div', null,
              h('div', { className: 'lp-editor-title' }, editor.name || selected),
              h('div', { className: 'lp-editor-meta' },
                `${byteLength(editor.content)} B · ${editor.content.length} 字符`,
                dirty ? h('span', { className: 'lp-dirty' }, ' · 未保存') : null)),
            h('div', { className: 'lp-actions' },
              h('button', {
                type: 'button', className: 'lp-btn primary',
                disabled: editor.saving || editor.loading || !dirty, onClick: save,
              }, editor.saving ? '保存中…' : '保存'),
              h('button', {
                type: 'button', className: 'lp-btn',
                disabled: editor.saving || !dirty, onClick: revert,
              }, '还原'))),
          editor.loading
            ? h('p', { className: 'lp-empty' }, '正在加载…')
            : h('textarea', {
              className: 'lp-textarea',
              value: editor.content,
              spellCheck: false,
              'aria-label': `编辑 ${editor.name || selected}`,
              placeholder: '此文件还没有内容。可以直接填写，或在对话里让 agent 引导。',
              onChange: event => setEditor(previous => ({ ...previous, content: event.target.value })),
              onKeyDown: event => {
                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                  event.preventDefault()
                  void save()
                }
              },
            }),
          coreWarning,
          editor.error
            ? h('div', { className: 'lp-inline-error', role: 'alert' },
              h('span', null, editor.error),
              editor.conflict
                ? h('button', { type: 'button', className: 'lp-btn quiet', onClick: () => { void openFile(editor.name) } }, '重新加载此文件')
                : null)
            : null,
          h('p', { className: 'lp-note' }, hasStore
            ? '保存只替换当前文件的草稿；发布后新会话生效，运行中的会话保持不变。'
            : '保存只替换当前文件；其它文件不会被改动。'))

        return h('div', { className: 'lp-stack' },
          h('section', { className: 'lp-card' },
            h('div', { className: 'lp-card-title' }, '人格文件',
              h('span', { className: 'lp-note' }, '六个已知文件名 · 单文件与总字符受限')),
            h('div', { className: 'lp-files' }, list, editorView)))
      }

      const ACTOR_LABELS = { panel: '面板', tool: '助手工具', command: '命令', bootstrap: '首次初始化' }
      const sourceLabel = source => source
        ? `${ACTOR_LABELS[source.actor] ?? source.actor}${source.note ? ` · ${source.note}` : ''}`
        : null

      const historyView = () => {
        const revisions = history?.revisions ?? []
        const ordered = [...revisions].sort((left, right) => right.revision - left.revision)
        const current = history?.current ?? status?.revision ?? null

        const list = ordered.length === 0
          ? h('p', { className: 'lp-empty' }, historyLoading ? '正在加载版本历史…' : '还没有发布任何版本。')
          : h('div', { className: 'lp-history' }, ...ordered.map(entry => {
            const source = entry.restoredFrom !== null
              ? `回滚自 r${entry.restoredFrom}`
              : entry.parent === null
                ? '初始版本'
                : `发布基于 r${entry.parent}`
            return h('button', {
              key: entry.revision,
              type: 'button',
              className: `lp-history-row ${selectedRevision === entry.revision ? 'on' : ''}`,
              onClick: () => openRevision(entry.revision),
            },
              h('span', { className: 'lp-history-id' }, `r${entry.revision}`),
              h('span', { className: 'lp-history-source' }, source),
              sourceLabel(entry.source) ? h('span', { className: 'lp-history-source' }, sourceLabel(entry.source)) : null,
              h('span', { className: 'lp-history-time' }, entry.createdAt),
              entry.revision === current ? h('span', { className: 'lp-badge' }, '当前') : null)
          }))

        const historyCard = h('section', { className: 'lp-card' },
          h('div', { className: 'lp-card-title' }, '版本历史',
            historyLoading ? h('span', { className: 'lp-note' }, '加载中…') : null),
          historyError ? h('p', { className: 'lp-inline-error', role: 'alert' }, historyError) : null,
          list)

        let detail = null
        if (revisionView !== null) {
          const target = revisionView.revision
          const live = revisionView.liveRevision
          const direction = revisionView.sameAsLive
            ? '此版本就是当前 live 版本。'
            : live === null
              ? `差异方向：尚无 live 版本 → r${target}`
              : `差异方向：当前 r${live} → r${target}（回滚后）`
          const files = revisionView.diff?.files ?? []
          detail = h('section', { className: 'lp-card lp-revision-detail' },
            h('div', { className: 'lp-card-title' },
              h('span', null, `r${target}`),
              revisionView.sameAsLive
                ? h('span', { className: 'lp-note' }, 'live')
                : h('span', { className: 'lp-note' }, `目标 r${target}`)),
            h('p', { className: 'lp-diff-direction' }, direction),
            sourceLabel(revisionView.manifest?.source)
              ? h('p', { className: 'lp-note' }, `更新来源：${sourceLabel(revisionView.manifest.source)}`) : null,
            revisionError ? h('p', { className: 'lp-inline-error', role: 'alert' }, revisionError) : null,
            files.length === 0
              ? h('p', { className: 'lp-empty' }, '没有可显示的差异。')
              : diffFiles(files, { onlyChanged: false }),
            revisionView.sameAsLive
              ? null
              : h('div', { className: 'lp-actions' },
                h('button', {
                  type: 'button',
                  className: 'lp-btn primary',
                  disabled: rollbackBusy,
                  onClick: () => rollback(target),
                }, rollbackBusy ? '回滚中…' : `回滚到 r${target}`)))
        } else if (revisionError) {
          detail = h('p', { className: 'lp-inline-error', role: 'alert' }, revisionError)
        }

        return h('div', { className: 'lp-stack' }, historyCard, detail)
      }

      return h('main', { className: 'laputa-panel' },
        h('style', null, PANEL_CSS),
        h('header', { className: 'lp-head' },
          h('div', null,
            h('p', { className: 'lp-kicker' }, 'DSH · 人格'),
            h('h1', null, '人格'),
            h('p', { className: 'lp-sub' }, '检查人格状态，编辑六份人格文档。保存写入草稿，发布后对新会话生效。')),
          h('div', { className: 'lp-dots' }, ...dots)),
        h('div', { className: 'lp-alerts' },
          error
            ? h('div', { className: 'lp-alert danger', role: 'alert' },
              h('span', null, error),
              h('button', { type: 'button', className: 'lp-btn quiet', onClick: () => setError('') }, '关闭提示'))
            : null,
          status !== undefined && !enabled
            ? h('div', { className: 'lp-alert warn', role: 'status' }, h('span', null, '人格插件当前未启用；保存只会修改文件，不会注入提示词。'))
            : null),
        tabbar,
        h('div', { className: 'lp-body', role: 'tabpanel' },
          tab === 'overview' ? overview() : tab === 'files' ? files() : tab === 'candidates' ? h(PersonaCandidates) : historyView(),
          notice ? h('div', { className: 'lp-toast', role: 'status' }, notice) : null))
    }

    function PersonaSettings(props) {
      const [enabled, setEnabled] = useState(undefined)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const mounted = useRef(false)
      const pending = useRef(false)
      const load = useCallback(() => {
        setError('')
        api('/status').then(data => {
          if (mounted.current) setEnabled(data.status.enabled)
        }).catch(cause => { if (mounted.current) setError(cause.message) })
      }, [])
      useEffect(() => {
        mounted.current = true
        load()
        return () => { mounted.current = false }
      }, [load])
      async function toggle() {
        if (pending.current || enabled === undefined) return
        pending.current = true
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const data = await api('/enabled', { method: 'POST', body: JSON.stringify({ enabled: !enabled }) })
          if (mounted.current) {
            setEnabled(data.enabled)
            setNotice(data.enabled ? '人格已启用，下次请求生效。' : '人格已关闭，文件与版本历史已保留。')
          }
        } catch (cause) {
          if (mounted.current) setError(cause.message)
        } finally {
          pending.current = false
          if (mounted.current) setBusy(false)
        }
      }
      return h('section', { className: 'laputa-settings', 'aria-busy': busy },
        h('style', null, `
          .laputa-settings{padding:24px;color:var(--dsw-alias-label-primary);max-width:720px}
          .laputa-settings h2{margin:0 0 20px;font-size:18px}
          .laputa-settings-row{display:flex;align-items:center;justify-content:space-between;gap:24px}
          .laputa-settings-label{font-size:14px;font-weight:600}
          .laputa-settings p{font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin:6px 0 0}
          .laputa-settings-switch{appearance:none;position:relative;flex:none;width:38px;height:22px;border:1px solid var(--dsw-alias-border-l3);border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);cursor:pointer}
          .laputa-settings-switch::after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-secondary)}
          .laputa-settings-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
          .laputa-settings-switch[aria-checked="true"]::after{left:19px;background:white}
          .laputa-settings-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px}
          .laputa-settings-switch:disabled{opacity:.5;cursor:default}
          .laputa-settings [role="alert"]{color:var(--dsw-alias-status-error, #b42318);margin-top:16px}
          .laputa-settings [role="status"]{margin-top:16px}
        `),
        h('h2', null, '人格与语气'),
        h('div', { className: 'laputa-settings-row' },
          h('div', null,
            h('span', { id: 'laputa-enabled-label', className: 'laputa-settings-label' }, '启用人格'),
            h('p', { id: 'laputa-enabled-description' }, '注入人格文档，未初始化时提供填写引导。关闭后保留文件与版本历史。')),
          h('button', { type: 'button', role: 'switch', className: 'laputa-settings-switch',
            'aria-labelledby': 'laputa-enabled-label', 'aria-describedby': 'laputa-enabled-description',
            'aria-checked': enabled === true, disabled: busy || enabled === undefined, onClick: toggle })),
        h('p', null, enabled === undefined ? '正在读取人格状态…' : '设置自动保存，重启后保留；下次请求生效，进行中的回复不受影响。'),
        error ? h('div', { role: 'alert' }, error, ' ', h('button', { type: 'button', onClick: enabled === undefined ? load : toggle, disabled: busy }, '重试')) : null,
        notice ? h('p', { role: 'status' }, notice) : null,
        // The tone editor belongs to dsh-vivy-tone; it registers into this
        // declared slot, so this page composes 人格 + 语气 without either
        // plugin importing the other.
        typeof props?.renderSlot === 'function' ? props.renderSlot('settings.laputa.item', {}) : null)
    }

    /* ---- per-Session engagement: the hero switch and the header chip ---- */

    const ENGAGE_ID = 'dsh-laputa-engage'
    const ENGAGE_EVENT = 'dsh-laputa/engagement'
    const ENGAGE_TEXT = '和她一起'
    const CHIP_TEXT = '人格已加载'

    const ENGAGE_CSS = `
      .diva-engage{--de-line:var(--dsw-alias-border-l3,rgba(127,127,127,.4));appearance:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;margin:0;padding:0 11px;height:26px;border:.5px solid var(--de-line);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,rgba(0,0,0,.6));font-family:var(--vivy-sans,"Segoe UI","PingFang SC",sans-serif);font-size:12px;font-weight:500;line-height:1;letter-spacing:.04em;white-space:nowrap;cursor:pointer;transition:background .15s ease,color .15s ease,border-color .15s ease}
      .diva-engage:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));color:var(--dsw-alias-label-primary)}
      .diva-engage:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2f6fed);outline-offset:3px}
      .diva-engage[data-engaged="1"]{border-color:var(--dsw-alias-brand-primary,#2f6fed);color:var(--dsw-alias-label-primary)}
      .diva-engage[data-engaged="1"]::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary,#2f6fed)}
      .diva-engage[data-state="locked"],.diva-engage[data-state="busy"]{cursor:default;opacity:.55}
      .diva-engage[data-state="error"]{border-color:var(--dsw-alias-state-error-primary,#c43b3b);color:var(--dsw-alias-state-error-primary,#c43b3b)}
      .diva-engaged{display:inline-flex;align-items:center;gap:5px;padding:0 8px;height:22px;border-radius:999px;background:var(--dsw-alias-state-business-tertiary,rgba(127,127,127,.08));color:var(--dsw-alias-label-secondary,rgba(0,0,0,.6));font-family:var(--vivy-sans,"Segoe UI","PingFang SC",sans-serif);font-size:11.5px;line-height:1;letter-spacing:.04em;white-space:nowrap}
      .diva-engaged::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary,#2f6fed)}
    `

    function ensureEngageStyle() {
      if (typeof document === 'undefined') return
      if (document.querySelector('style[data-plugin="dsh-laputa-engage"]') !== null) return
      const style = document.createElement('style')
      style.setAttribute('data-plugin', 'dsh-laputa-engage')
      style.textContent = ENGAGE_CSS
      document.head.appendChild(style)
    }

    /* One owner for the visible state of both surfaces: the hero button and the
       header chip read the same fetch, and a switch announces itself so the chip
       does not wait for a remount. */
    const engagementView = { sessionId: '', state: 'idle', engaged: false, error: '' }

    function paintEngage(button) {
      if (button === null || button === undefined) return
      const state = engagementView.state
      button.dataset.state = state
      // Engaged is its own attribute: a locked Session still shows the persona
      // is on, it just cannot be switched any more.
      button.dataset.engaged = engagementView.engaged ? '1' : '0'
      button.disabled = state === 'locked' || state === 'busy'
      button.setAttribute('aria-pressed', engagementView.engaged ? 'true' : 'false')
      button.textContent = ENGAGE_TEXT
      button.title = state === 'locked'
        ? (engagementView.engaged ? '这个会话已经开始，人格一直加载着，不能改了' : '这个会话已经开始，不能改了')
        : state === 'busy'
          ? '正在保存…'
          : state === 'error'
            ? engagementView.error || '没能读取这个会话的状态'
            : engagementView.engaged
              ? '已激活：这个会话加载人格，点一下取消'
              : '激活这个会话的人格'
    }

    function announceEngagement(sessionId, engaged) {
      if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
      window.dispatchEvent(new CustomEvent(ENGAGE_EVENT, { detail: { sessionId, engaged } }))
    }

    async function loadEngagement(sessionId) {
      engagementView.sessionId = sessionId
      try {
        const data = await api(`/engagement?sessionId=${encodeURIComponent(sessionId)}`)
        if (engagementView.sessionId !== sessionId) return
        engagementView.engaged = data.engaged === true
        engagementView.state = data.locked === true ? 'locked' : engagementView.engaged ? 'on' : 'idle'
        engagementView.error = ''
      } catch (cause) {
        if (engagementView.sessionId !== sessionId) return
        engagementView.state = 'error'
        engagementView.error = cause?.message || ''
      }
    }

    async function toggleEngagement() {
      const sessionId = engagementView.sessionId
      if (sessionId === '' || engagementView.state === 'locked' || engagementView.state === 'busy') return
      const next = !engagementView.engaged
      engagementView.state = 'busy'
      paintEngage(document.getElementById(ENGAGE_ID))
      try {
        const data = await api('/engagement', {
          method: 'POST',
          body: JSON.stringify({ sessionId, engaged: next }),
        })
        if (engagementView.sessionId !== sessionId) return
        engagementView.engaged = data.engaged === true
        engagementView.state = data.locked === true ? 'locked' : engagementView.engaged ? 'on' : 'idle'
        engagementView.error = ''
        announceEngagement(sessionId, engagementView.engaged)
      } catch (cause) {
        if (engagementView.sessionId !== sessionId) return
        engagementView.state = 'error'
        engagementView.error = cause?.message || ''
      }
      paintEngage(document.getElementById(ENGAGE_ID))
    }

    /**
     * Place the switch right of the wordmark. The headline is chrome the skin
     * draws, and the Session id rides the conversation root, so both anchors are
     * read from the live DOM instead of the React tree.
     */
    function mountEngage() {
      if (typeof document === 'undefined' || document.body === null) return
      const headline = document.querySelector('[class*="headline"]')
      const group = headline === null
        ? null
        : headline.querySelector('[class*="titleGroup"]')
          ?? headline.querySelector('[class*="headlineText"]')?.parentElement
      const sessionId = group?.closest('[data-conversation-session]')?.getAttribute('data-conversation-session') ?? ''
      const existing = document.getElementById(ENGAGE_ID)
      if (group === null || group === undefined || sessionId === '') {
        if (existing !== null) existing.remove()
        engagementView.sessionId = ''
        engagementView.state = 'idle'
        return
      }
      if (existing !== null && existing.parentElement === group && engagementView.sessionId === sessionId) {
        paintEngage(existing)
        return
      }
      ensureEngageStyle()
      const button = existing ?? document.createElement('button')
      button.id = ENGAGE_ID
      button.type = 'button'
      button.className = 'diva-engage'
      if (button.dataset.bound !== '1') {
        button.dataset.bound = '1'
        button.addEventListener('click', () => { void toggleEngagement() })
      }
      if (existing !== null && existing.parentElement !== group) existing.remove()
      group.appendChild(button)
      paintEngage(button)
      void loadEngagement(sessionId).then(() => {
        const current = document.getElementById(ENGAGE_ID)
        if (current !== null) paintEngage(current)
      })
    }

    function startEngageWatcher() {
      if (typeof document === 'undefined' || document.body === null) return
      mountEngage()
      // The hero may mount before or after this module loads: one more pass once
      // the document settles, then every DOM change goes through the observer.
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('load', () => { mountEngage() }, { once: true })
      }
      if (typeof MutationObserver === 'undefined') return
      let queued = null
      new MutationObserver(() => {
        if (queued !== null) return
        queued = setTimeout(() => {
          queued = null
          mountEngage()
        }, 300)
      }).observe(document.body, { childList: true, subtree: true })
    }

    /** The header chip: present only while this Session carries the persona. */
    function EngagedChip(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const [engaged, setEngaged] = useState(false)
      useEffect(() => {
        if (sessionId === '') {
          setEngaged(false)
          return undefined
        }
        let alive = true
        api(`/engagement?sessionId=${encodeURIComponent(sessionId)}`)
          .then(data => { if (alive) setEngaged(data.engaged === true) })
          .catch(() => { if (alive) setEngaged(false) })
        const listen = event => {
          const detail = event?.detail
          if (detail?.sessionId === sessionId) setEngaged(detail.engaged === true)
        }
        window.addEventListener(ENGAGE_EVENT, listen)
        return () => {
          alive = false
          window.removeEventListener(ENGAGE_EVENT, listen)
        }
      }, [sessionId])
      if (!engaged) return null
      return h('span', { className: 'diva-engaged', title: '这个会话和她一起：人格已加载' }, CHIP_TEXT)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'laputa', order: 6, label: () => '人格与语气', inject: () => ({}),
          children: { 'settings.laputa.item': { kind: 'single', scope: 'root' } },
        }, PersonaSettings))
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: 'laputa', inject: () => ({}) }, LaputaPanel,
        ))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: 'laputa', order: 14, label: () => '人格' }, Icon,
        ))
        // The state chip rides the Session header; the hero switch is placed by
        // `startEngageWatcher` because the headline keeps no slot of its own.
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register(
          { name: 'conversation.session.header.actions', id: 'laputa-engaged', order: -10, inject: () => ({}) },
          EngagedChip,
        ))
        startEngageWatcher()
      },
    }
  },
})
