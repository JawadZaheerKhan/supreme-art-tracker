// Size / GSM on the printed job card: the job's paper item (same text the
// paper picker fills in); with no paper item, the typed size only for an old
// job that still names its paper the pre-inventory way; otherwise blank -
// a job with no paper prints no paper size (owner, 2026-10-05).
function jobPrintSizeGsm(j, invItem) {
  if (invItem) return `${invItem.size || ''}${invItem.size && invItem.gsm ? ' / ' : ''}${invItem.gsm ? invItem.gsm + 'gsm' : ''}`;
  // Paper on the job but its record not loaded here: keep the stored size.
  if (j && j.inventory_item_id) return String(j.size || '');
  const p = (j && j.particulars) || {};
  const legacyPaper = Array.isArray(p.paper_types) && p.paper_types.some(Boolean);
  return legacyPaper ? String((j && j.size) || '') : '';
}
function buildPrintCard(j) {
  // Print template is sized for the shop's 8.5in × 12.5in job-card paper
  // (the original layout — restored after a brief experiment with a
  // tighter letter-friendly version that didn't fit the existing card stock).
  const v = x => esc(x || '');
  // Render plain YYYY-MM-DD as dd/mm/yyyy without timezone shift, matching
  // the app-wide convention.
  const fmt = d => d ? fmtDMY(d) : '';
  const coatings = Array.isArray(j.coatings) ? j.coatings : [];
  const p = coatSplitParticulars(j);   // a row per coating, as on the screen
  // P.O. Qty prints the job's own PO - MIL members included (owner,
  // 2026-10-05), same as the job card.
  const poQtyLabelPrint = 'P.O. Qty';
  const poQtyValuePrint = j.qty;
  // Paper source: prefer the live inventory item; fall back to the legacy
  // particulars fields for pre-inventory jobs.
  const invItem = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const paperType  = invItem ? (invItem.paper_type || '') : ((Array.isArray(p.paper_types) && p.paper_types[0]) || '');
  // Row 5's "Paper — Brand" cell prints paper type ONLY. Brand is left
  // blank by design so the cutting group can hand-write the actual
  // brand pulled from the store (which may be split across brands when
  // the store keeper issued from multiple sources).
  const paperBrandCombined = String(paperType || '').trim();
  // Secondary paper (if the PM ticked "Add 2nd paper" on the job form)
  // shows on the print card next to the primary as "primary | secondary".
  // Offcut side is underlined yellow so the operators know which portion
  // was auto-consumed on CTP forward vs which came from the store.
  const secRefPrint = p.secondary_paper || null;
  const secItemPrint = (secRefPrint && secRefPrint.inventory_item_id)
    ? inventoryAll.find(i => i.id === secRefPrint.inventory_item_id) : null;
  // Picked from another job's offcut (offcut_from) prints as OFFCUT too, with that job.
  const fromP = { p: p.offcut_from, s: secRefPrint && secRefPrint.offcut_from, t: p.third_paper && p.third_paper.offcut_from };
  const fromNoteP = (f) => f && f.job_id ? `<span style="font-size:.8em;font-weight:700;text-decoration:none;color:#000;"> (from E-${f.job_id})</span>` : '';
  // Patti, an offcut paper item or paper tagged OFFCUT all print boxed (owner, 2026-12-12).
  const primaryIsOffcutP = isOffcutLike(invItem) || !!(fromP.p && fromP.p.job_id);
  const secondaryIsOffcutP = isOffcutLike(secItemPrint) || !!(fromP.s && fromP.s.job_id);
  const secondaryPaperLabel = secItemPrint ? paperGroupLabel(secItemPrint) : '';
  // 3rd paper - printed beside the 2nd (only with one).
  const thirdRefPrint = secondaryPaperLabel ? (p.third_paper || null) : null;
  const thirdItemPrint = (thirdRefPrint && thirdRefPrint.inventory_item_id)
    ? inventoryAll.find(i => i.id === thirdRefPrint.inventory_item_id) : null;
  const thirdIsOffcutP = isOffcutLike(thirdItemPrint) || !!(fromP.t && fromP.t.job_id);
  const thirdPaperLabel = thirdItemPrint ? paperGroupLabel(thirdItemPrint) : '';
  const offcutStylePrint = 'text-decoration:underline;text-decoration-color:#1d4ed8;text-decoration-thickness:2px;text-underline-offset:2px;color:#1e3a8a;';
  // An offcut paper is SAID on the printed card - a boxed "OFFCUT" before the
  // paper - not only shown by the underline, which is easy to miss on the
  // floor (owner, 2026-10-13). Boxed in black so it prints in mono too.
  const offcutTagPrint = '<span style="display:inline-block;border:1.5px solid #000;border-radius:3px;padding:0 4px;margin-right:4px;font-weight:800;color:#000;letter-spacing:.04em;text-decoration:none;">OFFCUT</span>';
  // A Patti paper prints PATTI in the box (owner, 2026-12-12).
  const pattiP = { p: isPattiItem(invItem), s: isPattiItem(secItemPrint), t: isPattiItem(thirdItemPrint) };
  const tagWordP = (html, patti) => patti ? html.replace('>OFFCUT<', '>PATTI<') : html;
  const offcutPaperPrint = (label, patti) => `${tagWordP(offcutTagPrint, patti)}<span style="${offcutStylePrint}">${v(String(label || '').replace(/^(OFFCUT|PATTI)\s*·\s*/i, ''))}</span>`;
  // The 2nd and 3rd paper print in the job card's green (owner, 2026-10-21):
  // their cells, their text and their packets in the Packets cell.
  const EXTRA_GREEN = '#166534';
  const extraCellStyle = 'background:#dcfce7;-webkit-print-color-adjust:exact;print-color-adjust:exact;';
  const extraPaperPrint = (label, isOff, patti) => isOff
    ? `${tagWordP(offcutTagPrint, patti)}<span style="${offcutStylePrint}color:${EXTRA_GREEN};text-decoration-color:${EXTRA_GREEN};">${v(String(label || '').replace(/^(OFFCUT|PATTI)\s*·\s*/i, ''))}</span>`
    : `<span style="color:${EXTRA_GREEN};">${v(label)}</span>`;
  const extraPkts = (n, isOff) => `<span style="color:${EXTRA_GREEN};font-weight:800;${isOff ? `text-decoration:underline;text-decoration-color:${EXTRA_GREEN};text-decoration-thickness:2px;text-underline-offset:2px;` : ''}">${n}</span>`;
  const paperCellHtml = (() => {
    const primaryHtml = primaryIsOffcutP ? offcutPaperPrint(paperBrandCombined, pattiP.p) : v(paperBrandCombined);
    if (!secondaryPaperLabel) return primaryHtml;
    const secondaryHtml = secondaryIsOffcutP ? offcutPaperPrint(secondaryPaperLabel, pattiP.s) : v(secondaryPaperLabel);
    return `${primaryHtml} &#124; ${secondaryHtml}`;
  })();
  // Packets: "primary_pkts | secondary_pkts" when secondary is set. The
  // secondary count is a slice of the total (5 offcut of a 10-packet job
  // means "5 primary | 5 secondary", NOT "10 | 5"). Primary yellow-under
  // when primary paper is offcut, secondary yellow-under when it is.
  // The two papers can be cut differently now. When they share a cut, the
  // printed card says it once at the end, as it always has ("20 + 30 · 1/2").
  // When they differ, each quantity carries its own ("20 1/2 + 30 1/1") - one
  // trailing figure would otherwise be read as applying to both, and the man
  // on the machine cuts from this sheet of paper.
  const cutMain = p.sheet_cut || '1/1';
  const cutSec  = (secRefPrint && secRefPrint.sheet_cut) || '1/1';
  const cutThird = (thirdRefPrint && thirdRefPrint.sheet_cut) || '1/1';
  const sameCut = cutMain === cutSec && (!thirdPaperLabel || cutMain === cutThird);
  const cutTag  = (c) => `<span class="pc-cut">${esc(c)}</span>`;
  const packetsCellHtml = (() => {
    const totalPkts = parseFloat(p.quantity_of_packets);
    const secPkts   = secRefPrint ? (parseFloat(secRefPrint.packets) || 0) : 0;
    const displayFallback = packetsDisplay(j) || v(p.quantity_of_packets);
    if (!secondaryPaperLabel || !secPkts || !Number.isFinite(totalPkts) || totalPkts <= 0) {
      return displayFallback + (p.sheet_cut ? ` &middot; <span class="pc-cut">${esc(p.sheet_cut)}</span>` : '');
    }
    const thirdPkts = thirdPaperLabel ? (parseFloat(thirdRefPrint.packets) || 0) : 0;
    const primaryPkts = Math.max(0, +(totalPkts - secPkts - thirdPkts).toFixed(2));
    const primaryPart = primaryIsOffcutP
      ? `<span style="${offcutStylePrint}">${primaryPkts}</span>`
      : String(primaryPkts);
    const secondaryPart = extraPkts(secPkts, secondaryIsOffcutP);
    if (thirdPkts > 0) {
      // Three papers: the same layout, a size smaller so all three fit.
      const thirdPart = extraPkts(thirdPkts, thirdIsOffcutP);
      const three = !p.sheet_cut ? `${primaryPart} + ${secondaryPart} + ${thirdPart}`
        : sameCut
          ? `${primaryPart} + ${secondaryPart} + ${thirdPart} &middot; ${cutTag(cutMain)}`
          : `${primaryPart} ${cutTag(cutMain)} + ${secondaryPart} ${cutTag(cutSec)} + ${thirdPart} ${cutTag(cutThird)}`;
      return `<span style="font-size:0.82em;">${three}</span>`;
    }
    if (!p.sheet_cut) return `${primaryPart} + ${secondaryPart}`;
    return sameCut
      ? `${primaryPart} + ${secondaryPart} &middot; ${cutTag(cutMain)}`
      : `${primaryPart} ${cutTag(cutMain)} + ${secondaryPart} ${cutTag(cutSec)}`;
  })();
  // Sheets Qty: "1st + 2nd" (+ 3rd) when the job has a 2nd paper, split the
  // same way as the job card on screen (owner, 2026-10-26) - the extra papers
  // in green like their packets, a size smaller so it fits the cell.
  const sheetsCellHtml = (() => {
    const total = parseFloat(j.sheets) || 0;
    if (!secondaryPaperLabel || !secRefPrint || !total) return v(j.sheets);
    const secSh = Math.round((parseFloat(secRefPrint.packets) || 0) * secondaryPacketSheets(j) * secondaryCutPieces(j));
    if (!secSh) return v(j.sheets);
    const thirdSh = thirdPaperLabel ? Math.round((parseFloat(thirdRefPrint.packets) || 0) * thirdPacketSheets(j) * thirdCutPieces(j)) : 0;
    const primSh = Math.max(0, total - secSh - thirdSh);
    const parts = [primaryIsOffcutP ? `<span style="${offcutStylePrint}">${primSh}</span>` : String(primSh), extraPkts(secSh, secondaryIsOffcutP)];
    if (thirdSh) parts.push(extraPkts(thirdSh, thirdIsOffcutP));
    return `<span style="font-size:${thirdSh ? '0.76em' : '0.86em'};white-space:nowrap;">${parts.join(' + ')}</span>`;
  })();
  const coatLabel = name => {
    const label = name === 'Color Seal' ? 'Colour Seal' : name;
    return `<span class="pc-coat-box pc-coat-on">✓</span><span class="pc-coat-label-on">${label}</span>`;
  };
  const cell = (label, val) => `<td><div class="pc-label">${label}</div><div class="pc-value">${v(val)}</div></td>`;
  const dateCell = (label, val) => `<td><div class="pc-label">${label}</div><div class="pc-value">${fmt(val)}</div></td>`;
  // Priority cell — colored by level. Normal=black, Urgent=dark blue,
  // Most Urgent=green. Legacy Low/Medium/High values are normalized to
  // the new names before picking the class so old job cards still print
  // correctly.
  const priorityCell = (label, val) => {
    const norm = normalizePriority(val);
    const cls  = norm === 'Most Urgent' ? 'pc-prio-most-urgent'
               : norm === 'Urgent'      ? 'pc-prio-urgent'
               :                          'pc-prio-normal';
    return `<td><div class="pc-label">${label}</div><div class="pc-value ${cls}">${v(norm)}</div></td>`;
  };

  const dataRow = r => {
    // Ready to Delivery Qty prints "cartons | packets" exactly like the
    // on-screen job card - the packets (Carton Shipper) live in their own
    // key, ready_packets_qty, so printing just this row's quantity dropped
    // them (owner, 2026-10-05: E-792).
    const readyCartonsPrint = () => {
      const cartons = String((p.delivered_cartons_qty && p.delivered_cartons_qty.quantity) || '').trim();
      const packets = String((p.ready_packets_qty && p.ready_packets_qty.quantity) || '').trim();
      return packets ? `${cartons} | ${packets} Carton Shipper` : cartons;
    };
    const qtyOut = (r.key === 'delivered_cartons_qty' ? v(readyCartonsPrint()) : v(p[r.key]?.quantity))
      + (jcWithDieNote(p, r.key) ? `<div style="font-size:.78em;font-weight:700;">${esc(jcWithDieNote(p, r.key))}</div>` : '');
    // A sheets row and its waste row with the same entry: Details / Name / Signature once across both (owner,
    // 2026-11-30 - as on the screen's job card); a light line between the two.
    const cls = 'pp-data-row' + (printPairTop.has(r.key) ? ' pp-pair-top' : '') + (printPairBot.has(r.key) ? ' pp-pair-bot' : '');
    if (printMerged.has(r.key) && printPairBot.has(r.key)) return `
    <tr class="${cls}">
      <td class="pp-row-label">${r.label}</td>
      <td>${qtyOut}</td>
    </tr>`;
    const rs = printMerged.has(r.key) ? ' rowspan="2"' : '';
    // Ready to Delivery Qty (with its Carton Shipper) prints who checked it at Ready to Deliver - not Pasting's date,
    // machine and people copied onto it (owner, 2026-12-23), as on the screen.
    const rb = JC_NO_DATE_ROWS.has(r.key) ? jcReadyByline(j) : null;
    return `
    <tr class="${cls}">
      <td class="pp-row-label">${r.label}</td>
      <td${rs}>${rb ? '' : v(p[r.key]?.details)}</td>
      <td>${qtyOut}</td>
      <td${rs}>${rb ? esc(rb.machines.join(' | ')) : v(p[r.key]?.name)}</td>
      <td${rs}>${rb ? esc(rb.people.join(' | ')) : v(p[r.key]?.signature)}</td>
    </tr>`;
  };
  // Row 6 (coatings) now lives inline in the pc-table showing ONLY the
  // coatings the user actually ticked. Row 5's last cell already holds
  // the combined "PAPER - BRAND" text, so the papers checkbox strip and
  // the two full coating rows in the old pp-table specs section are gone.
  // Row 7 (CTP setup) also lives in the pc-table so we skip these keys
  // from the particulars pp-table to avoid duplicate rows.
  const PRINT_SKIP_PARTICULARS = new Set([
    'artworks_matter_approval', 'shade_card', 'plates', 'no_of_colors',
  ]);
  const commentsRow = `
    <tr class="pp-comments-row">
      <td class="pp-row-label" style="vertical-align:top;">Comments</td>
      <td colspan="4" style="vertical-align:top;">${v(p.comments)}</td>
    </tr>`;
  const printRowList = particularsRowsFor(j).filter(r => !PRINT_SKIP_PARTICULARS.has(r.key));
  const printMerged = new Set(), printPairTop = new Set(), printPairBot = new Set();
  const pv = (k, sub) => String((p[k] && p[k][sub]) || '').trim();
  printRowList.forEach((r, i) => {
    const w = printRowList[i + 1];
    if (!w || !JC_PAIR_TOPS.has(r.key) || JC_ROW_PAIR[r.key] !== w.key) return;
    printPairTop.add(r.key); printPairBot.add(w.key);
    const same = ['details', 'name', 'signature'].every(s => jcPairSame(pv(r.key, s), pv(w.key, s), s === 'details'));   // older jobs: an empty waste box counts (owner, 2026-11-30)
    if (same && ['details', 'name', 'signature'].some(s => pv(r.key, s))) { printMerged.add(r.key); printMerged.add(w.key); }
  });
  const partRows = printRowList.map(dataRow).join('') + commentsRow;
  // More rows than the page has room for (13; 12 with the Special Colors block): the same height shared out, so the
  // card stays on one page.
  const roomRows = Array.isArray(p.special_colors) && p.special_colors.length ? 12 : 13;
  const rowPx = Math.max(18, Math.floor(roomRows * 30 / printRowList.length));
  const tightRows = printRowList.length > roomRows
    ? ` style="--pp-row:${rowPx}px;--pp-pad:1px;--pp-font:${Math.min(14, Math.floor((rowPx - 4) / 1.1 * 0.75 * 2) / 2)}pt;"` : '';

  // Row 6 — only the coatings that were actually ticked, one line. Falls
  // back to a placeholder so the row height doesn't collapse when no
  // coating is chosen (keeps the whole card layout on one printed page).
  const coatingRow = (() => {
    if (!coatings.length) {
      return `
        <tr class="pc-coat-row">
          <td colspan="7"><div class="pc-label">Coatings</div><div class="pc-value" style="color:#666;font-weight:400;">—</div></td>
        </tr>`;
    }
    return `
      <tr class="pc-coat-row">
        <td colspan="7">
          <div class="pc-label">Coatings</div>
          <div class="pc-value" style="text-align:left;">
            ${coatings.map(c => `<span style="margin-right:18px;white-space:nowrap;">${coatLabel(c)}</span>`).join('')}
          </div>
        </td>
      </tr>`;
  })();

  // Row 7 — quick CTP-setup line. Values come from the same particulars
  // entries that used to have their own particulars rows; those rows are
  // filtered out of the pp-table below to avoid duplication.
  // Colspan layout: 2 | 1 | 1 | 2 | 1 = 7 cells so "No. of Colors"
  // doesn't wrap onto a second line.
  //
  // Artworks & Matter Approval + Shade Card render as tick-boxes exactly
  // like coatings: FILLED green ✓ when the modal (or the Station stage 0
  // for shade card) has recorded 'Yes' in particulars.<key>.quantity;
  // otherwise an empty box for the CTP operator to tick by hand.
  //
  // Name is auto-populated from whichever CTP-stage field the Station
  // touched — Plates / No. of Colors / Shade Card all get stamped with
  // the operator's name by the server, so any one of them is the source.
  const p_amma  = p.artworks_matter_approval || {};
  const p_sc    = p.shade_card               || {};
  const p_plt   = p.plates                   || {};
  const p_col   = p.no_of_colors             || {};
  const ammaOn  = String(p_amma.quantity || '').trim().toLowerCase() === 'yes';
  const scOn    = String(p_sc.quantity   || '').trim().toLowerCase() === 'yes';
  const leafletOn = String((p.inside_leaflet || {}).quantity || '').trim().toLowerCase() === 'yes';   // owner, 2026-10-30
  const noScOn  = String((p.no_shade_card || {}).quantity || '').trim().toLowerCase() === 'yes';   // owner, 2026-12-28
  const eLeafOn = String((p.e_leaflet || {}).quantity || '').trim().toLowerCase() === 'yes';
  const platesVal = p_plt.quantity || p_plt.details || '';
  const colorsVal = p_col.quantity || p_col.details || '';
  // Prefer the station-stamped name from any of the CTP fields; artworks
  // is a fallback for the pre-station "typed at desk" case.
  const ctpName = ctpPersonName(p);
  const tickBox = on => `<span class="pc-coat-box${on ? ' pc-coat-on' : ''}">${on ? '✓' : ''}</span>`;
  // Design changes (owner, 2026-12-03): a Design changed job prints what the designers changed, and who signed,
  // before the CTP row. Kept to one short row so the card still fits its page.
  const dz = (j.design && typeof j.design === 'object') ? j.design : {};
  // A New product prints Design's check instead (owner, 2026-12-05): verified or not, and any notes.
  const dzVerify = j.job_type !== 'design_change' && dz.kind !== 'artwork';
  // On every job card, a Repeat too (owner, 2026-12-15): Design check | Remarks | Designer - sign - the check and the
  // sign one column each, Remarks the rest (the artwork changes / notes print there too). The category is under
  // the job code now.
  const dzCell = 'font-size:9.5pt;line-height:1.2;white-space:pre-wrap;max-height:2.5em;overflow:hidden;';
  const designRow = `
    <tr class="pc-design-row">
      <td colspan="1"><div class="pc-label">Design check</div><div class="pc-value" style="font-size:9pt;line-height:1.15;">${dzVerify
        ? `${tickBox(!!dz.verified)} Verified`
        : `${tickBox(dz.status === 'done')} Artwork changed`}</div></td>
      <td colspan="5"><div class="pc-label">Remarks</div><div class="pc-value" style="${dzCell}">${[dz.changes ? (dzVerify ? '' : 'Changes: ') + esc(dz.changes) : '', dz.remarks ? esc(dz.remarks) : ''].filter(Boolean).join(' &middot; ') || '&nbsp;'}</div></td>
      <td colspan="1"><div class="pc-label">Designer - sign</div><div class="pc-value" style="font-size:9.5pt;text-transform:uppercase;overflow-wrap:anywhere;">${dz.status === 'done' && designSignerName(dz) ? esc(designSignerName(dz)) : '&nbsp;'}</div></td>
    </tr>`;
  const ctpRow = designRow + `
    <tr class="pc-ctp-row">
      <td colspan="2"><div class="pc-label"><span style="display:inline-flex;align-items:center;gap:6px;">${tickBox(ammaOn)}Artworks &amp; Matter Approval</span></div></td>
      <td colspan="1"><div class="pc-label">Shade Card</div><div class="pc-value" style="font-size:8.5pt;line-height:1.5;white-space:nowrap;">${tickBox(scOn)} Yes &nbsp;${tickBox(noScOn)} No</div></td>
      <td colspan="1"><div class="pc-label">Leaflet</div><div class="pc-value" style="font-size:8.5pt;line-height:1.5;">${tickBox(leafletOn)} Inside<br>${tickBox(eLeafOn)} E-Leaflet</div></td>
      <td colspan="1"><div class="pc-label">Plates</div><div class="pc-value">${v(platesVal)}</div></td>
      <td colspan="1"><div class="pc-label">Colors</div><div class="pc-value">${v(colorsVal)}</div></td>
      <td colspan="1"><div class="pc-label">Name</div><div class="pc-value" style="font-size:11pt;overflow-wrap:anywhere;text-transform:uppercase;">${v(ctpName) || '&nbsp;'}</div></td>
    </tr>`;

  // Rows 8–12 — Special Colors block. Each special color is one column of
  // a nested grid; the block is 5 rows tall (1 header + 4 mix slots).
  // Cap at 5 specials to keep the columns wide enough to read. Font size
  // scales with the number of filled mix rows: fewer entries = larger
  // text (so a 1-mix special reads big; a 4-mix one packs closer).
  const rawSpecials = Array.isArray(p.special_colors) ? p.special_colors : [];
  const specials = rawSpecials
    .filter(s => s && (s.name || (Array.isArray(s.mix) && s.mix.some(m => m && (m.color || m.pct)))))
    .slice(0, 5);
  const specialsBlock = (() => {
    if (!specials.length) return '';
    const cols = specials.length;
    const blockHtml = specials.map(s => {
      const mixes = Array.isArray(s.mix) ? s.mix.filter(m => m && (m.color || m.pct)) : [];
      const filled = mixes.length;
      // Font size scales roughly with height per row (block height ÷ rows).
      const fs = filled <= 1 ? 20 : filled <= 2 ? 16 : filled <= 3 ? 13 : 11;
      const rowsHtml = Array.from({ length: 4 }, (_, i) => {
        const m = mixes[i] || {};
        const color = m.color ? v(m.color) : '&nbsp;';
        const pctRaw = m.pct ? String(m.pct).trim() : '';
        const pct = pctRaw ? (pctRaw.endsWith('%') ? v(pctRaw) : v(pctRaw + '%')) : '&nbsp;';
        return `
          <div class="pc-sc-mix" style="font-size:${fs}pt;">
            <div class="pc-sc-name">${color}</div>
            <div class="pc-sc-pct">${pct}</div>
          </div>`;
      }).join('');
      return `
        <div class="pc-sc-block">
          <div class="pc-sc-head">${v(s.name)}</div>
          <div class="pc-sc-mixes">${rowsHtml}</div>
        </div>`;
    }).join('');
    return `
      <tr class="pc-specials-row">
        <td colspan="7" style="padding:0;">
          <div class="pc-sc-grid" style="grid-template-columns:repeat(${cols},1fr);">
            ${blockHtml}
          </div>
        </td>
      </tr>`;
  })();

  return `
    <!-- Job-card-specific print styles. The shop's job-card paper is 8.5"×12.5"
         (taller than A4), so we override the global @page rule. We also make
         the Particulars rows tall enough to write into by hand, and give the
         Comments row a generous block. !important is necessary because the
         global #print-area / .pp-table rules use plain selectors.
         CRITICAL: the global rule forbids page breaks inside ANY table, which
         pushes our taller particulars table onto a blank page 2. We override
         that here so individual rows are kept together but the table itself
         is allowed to flow — though with our heights it should still fit on
         one page. -->
    <style>
      @media print {
        @page { size: 8.5in 12.5in; margin: 0; }
        #print-area { width: 8.5in !important; padding: 0.22in 0.4in !important; }
        /* Allow tables AND rows to break across pages so nothing
           silently disappears. Previously the tr rule had
           break-inside: avoid, which pushed any row that could not
           fully fit onto a "page 2" - and since the sheet is a
           single 8.5x12.5 sheet, page 2 never printed. Result:
           Delivered Cartons Qty, Comments and Signature were
           rendered in the DOM but never made it to paper. Auto
           lets the row clip visibly at the paper edge and lets
           remaining rows fall to the next physical sheet if the
           printer keeps going. */
        #print-area table { page-break-inside: auto !important; break-inside: auto !important; }
        #print-area tr    { page-break-inside: auto !important; break-inside: auto !important; }
      }
      /* Original pre-10am layout — bigger header, comfortable row heights.
         Data rows are a touch tighter now (was 36px) because the pc-table
         picked up 3 extra rows (coatings, CTP setup, Special Colors block)
         that had to earn their space without pushing the last particulars
         line off the 12.5in sheet. */
      .pc-logo   { height: 80px !important; }
      .pc-serial { font-size: 20pt !important; font-weight: 800 !important; }
      .pc-title  { margin: -14px 0 0 !important; }
      .pc-doc-code { margin: 0 0 2px !important; }
      /* Particulars data cells — typed values in DETAILS / QUANTITY /
         NAME / SIGNATURE. Bumped 11pt -> 14pt so numbers read from
         across the floor. Cells are locked to a single line
         (nowrap + hidden overflow) and fitPrintCardText() shrinks the
         value if it would otherwise clip, so a long name never
         doubles the row height. The label column stays at its own
         (larger, wrap-friendly) font. */
      .pp-table .pp-data-row td {
        height: var(--pp-row, 30px) !important; padding: var(--pp-pad, 3px) 10px !important;
        line-height: 1.1;
      }
      /* Typed values (DETAILS / QUANTITY / NAME / SIGNATURE) — 14pt,
         single-line, clipped on overflow. fitPrintCardText() shrinks
         them if they'd otherwise clip. */
      .pp-table .pp-data-row td:not(.pp-row-label) {
        font-size: var(--pp-font, 14pt);
        white-space: nowrap; overflow: hidden;
      }
      /* Left-column labels — smaller than the values so the longest
         ones ("Delivered Cartons Qty", "Coating Waste Sheets") stay
         on a single line inside the ~28%-wide label column. */
      .pp-table .pp-data-row td.pp-row-label {
        font-size: 10pt; white-space: nowrap;
      }
      .pp-table .pp-comments-row td { height: 60px !important; padding: 4px 10px !important; font-size: 11pt; }
      /* A sheets row and its waste row: a light line between them (owner, 2026-11-30). */
      .pp-table tr.pp-pair-top > td:not([rowspan]) { border-bottom-color: #b5b5b5 !important; }
      .pp-table tr.pp-pair-bot > td { border-top-color: #b5b5b5 !important; }
      .pc-sig { margin-top: 4px !important; }

      /* Typed/user data prints in blue; LABELS and HEADINGS stay black.
         Force exact-color so browsers don't strip ink-saving colors. */
      .pc-value, .pp-data-row td:not(.pp-row-label),
      .pp-comments-row td:not(.pp-row-label), .pc-cut {
        color: #1e40af !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* Cut selection beside Sheets Qty — make it pop a touch more. */
      .pc-cut { font-weight: 700 !important; }
      /* Ticked checkboxes (coatings + paper-type) print as a SOLID green
         box with a white tick inside. The earlier outline-only style was
         too faint on most office printers — a filled square reads as
         "active" from across the shop floor. */
      .pc-coat-on {
        background: #166534 !important;
        color: #ffffff !important;
        border-color: #166534 !important;
        font-weight: 700 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .pc-coat-label-on {
        color: #166534 !important;
        font-weight: 700 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* All identifier fields on the print card render UPPERCASE.
         Storage in the DB stays lowercase (kept the case-insensitive
         dedupe), text-transform is display-only. Same rule pattern
         is mirrored in the app CSS at the top of the file so the
         on-screen view matches the print. */
      .pc-value.pc-jobname, .pc-value.pc-company, .pc-value.pc-brand,
      .pc-value.pc-machine, .pc-value.pc-code {
        text-transform: uppercase !important;
        letter-spacing: 0.02em !important;
      }
      /* Job Name is the most-read field on the shop floor — bumped
         slightly so it stands out from the other setup values. */
      .pc-value.pc-jobname { font-size: 15pt !important; font-weight: 700 !important; }
      /* Job priority — colored by new level names. Overrides the blue
         .pc-value rule. Normal=black, Urgent=dark blue, Most Urgent=green. */
      .pc-value.pc-prio-normal      { color: #000000 !important; font-weight: 700 !important; }
      .pc-value.pc-prio-urgent      { color: #dc2626 !important; font-weight: 700 !important; }
      .pc-value.pc-deadline         { color: #dc2626 !important; font-weight: 700 !important; }
      .pc-value.pc-prio-most-urgent { color: #166534 !important; font-weight: 700 !important; }
      .pc-value.pc-prio-normal, .pc-value.pc-prio-urgent, .pc-value.pc-prio-most-urgent {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* SHADE CARD banner — same slot / size / weight as URGENT, always
         pink so the floor immediately reads "this run is a proof, not
         production". Overrides the generic .pc-value blue rule. */
      .pc-value.pc-shade-card-tag {
        color: #be185d !important;
        font-weight: 800 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* MIL Qty — a group's standing quantity, not a real per-job PO.
         Overrides the generic .pc-value blue rule so it prints purple,
         matching the on-screen job card and Edit/View modal. */
      .pc-value.pc-mil-qty {
        color: #7c3aed !important;
        font-weight: 700 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .pc-value.pc-mil-tag {
        color: #7c3aed !important;
        font-weight: 800 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      /* Special-colors block prints its filled cells in the same blue as
         the other typed values, but the header stripe stays black-on-grey
         so the color name reads as a label. */
      .pc-sc-mix .pc-sc-name, .pc-sc-mix .pc-sc-pct {
        color: #1e40af !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .pc-sc-head {
        color: #000 !important;
        background: #eee !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    </style>
    <img class="pc-watermark" src="/logo.png" alt="">
    <div class="pc-content">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">
      <div style="display:flex;flex-direction:column;gap:2px;">
        <div class="pc-serial" style="text-align:left;padding-top:8px;">E-${v(j.id)}</div>
        ${(j.stock_group_name || j.group_job_id) ? '<div class="pc-mil-tag pc-value" style="font-size:16pt;font-weight:800;letter-spacing:.08em;line-height:1.1;margin-top:2px;color:#7c3aed !important;">MIL</div>' : ''}
        ${(() => {
          const norm = normalizePriority(j.priority);
          // Only surface Urgent / Most Urgent on the printed card —
          // Normal is the default and doesn't need to shout. When
          // shown, print just the word (no "PRIORITY:" label) in a
          // larger, colour-coded, bold style so it reads from across
          // the shop floor.
          if (norm !== 'Urgent' && norm !== 'Most Urgent') return '';
          const cls = norm === 'Most Urgent' ? 'pc-prio-most-urgent' : 'pc-prio-urgent';
          return `<div class="pc-priority-tag pc-value ${cls}" style="font-size:16pt;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;line-height:1.1;margin-top:2px;">${v(norm)}</div>`;
        })()}
        ${(() => {
          // The job's category under its code (owner, 2026-12-15), no longer in the Design row.
          const cat = j.job_type === 'new_product' ? ['NEW PRODUCT', '#7c3aed'] : j.job_type === 'design_change' ? [j.is_shade_card ? 'ARTWORK CHANGED' : 'REPEAT · ARTWORK CHANGED', '#0284c7'] : j.job_type === 'repeat' ? ['REPEAT', '#1e40af'] : null;
          return cat ? `<div class="pc-value" style="font-size:12pt;font-weight:800;letter-spacing:0.05em;line-height:1.1;margin-top:2px;color:${cat[1]} !important;">${cat[0]}</div>` : '';
        })()}
        ${j.is_shade_card ? `<div class="pc-shade-card-tag pc-value" style="font-size:16pt;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;line-height:1.1;margin-top:2px;color:#be185d !important;">SHADE CARD</div>` : ''}
      </div>
      <img class="pc-logo" src="/logo.png" alt="Supreme Art">
    </div>
    <h1 class="pc-title">JOB CARD</h1>
    <div class="pc-doc-code">PRD/QR/002</div>
    <table class="pc-table">
      <tr>
        ${dateCell('Date', j.dateissued)}
        ${dateCell('Received by LM', jcLmReceivedISO(j))}
        <td><div class="pc-label">Deadline</div><div class="pc-value pc-deadline">${fmt(j.deadline)}</div></td>
        <td><div class="pc-label">${poQtyLabelPrint}</div><div class="pc-value">${v(poQtyValuePrint)}</div></td>
        <td colspan="2"><div class="pc-label">Machine Name</div><div class="pc-value pc-machine">${v(jobCardMachineText(j))}</div></td>
        ${cell('Ups', j.ups)}
      </tr>
      <tr>
        <td colspan="5"><div class="pc-label">Job Name${productSeqText(j) ? ` <span style="float:right;font-weight:700;">(${esc(productSeqText(j))} of this product)</span>` : ''}</div><div class="pc-value pc-jobname">${v(j.name)}</div></td>
        <td colspan="2"><div class="pc-label">Company</div><div class="pc-value pc-company">${v(j.client)}</div></td>
      </tr>
      <tr>
        <td colspan="2"><div class="pc-label">Size / GSM</div><div class="pc-value">${v(jobPrintSizeGsm(j, invItem))}</div></td>
        <td colspan="2"><div class="pc-label">Cutting Size / GSM</div><div class="pc-value">${v(p.cutting_size_gsm)}</div></td>
        <td colspan="1"><div class="pc-label">Sheets Qty</div><div class="pc-value">${sheetsCellHtml}</div></td>
        <td colspan="2"><div class="pc-label">Quantity of Packets / Cut</div><div class="pc-value">${packetsCellHtml}</div></td>
      </tr>
      <tr>
        <td colspan="2"><div class="pc-label">P.O. No.</div><div class="pc-value">${v(j.ref)}</div></td>
        <td colspan="1"><div class="pc-label">Batch No.</div><div class="pc-value">${v(j.bno)}</div></td>
        <td colspan="2"><div class="pc-label">Code</div><div class="pc-value pc-code">${v(j.jobcode)}</div></td>
        <td colspan="2"><div class="pc-label">Printed UC Qty</div><div class="pc-value">${v(j.cartonqty)}</div></td>
      </tr>
      <tr>
        <td colspan="1"><div class="pc-label">Mfg Date</div><div class="pc-value">${fmt(j.mfgdate)}</div></td>
        <td colspan="1"><div class="pc-label">Exp Date</div><div class="pc-value">${fmt(j.expdate)}</div></td>
        <td colspan="1"><div class="pc-label">MRP</div><div class="pc-value">${v(j.mrp)}</div></td>
        ${(() => {
          // MRP is one column (owner, 2026-10-21), so the papers get four:
          // the main paper alone, main + 2nd Paper, or main + 2nd + 3rd Paper.
          const primaryOnlyHtml = (primaryIsOffcutP ? offcutPaperPrint(paperBrandCombined, pattiP.p) : v(paperBrandCombined)) + fromNoteP(fromP.p);
          if (!secondaryPaperLabel) {
            return `<td colspan="4"><div class="pc-label">Paper &mdash; Brand</div><div class="pc-value pc-brand">${primaryOnlyHtml}</div></td>`;
          }
          const secondaryHtml = extraPaperPrint(secondaryPaperLabel, secondaryIsOffcutP, pattiP.s) + fromNoteP(fromP.s);
          const extraLabel = (t) => `<div class="pc-label" style="color:${EXTRA_GREEN};font-weight:700;">${t}</div>`;
          if (!thirdPaperLabel) {
            return `
            <td colspan="3"><div class="pc-label">Paper &mdash; Brand</div><div class="pc-value pc-brand">${primaryOnlyHtml}</div></td>
            <td colspan="1" style="${extraCellStyle}">${extraLabel('2nd Paper')}<div class="pc-value pc-brand">${secondaryHtml}</div></td>
          `;
          }
          const thirdHtml = extraPaperPrint(thirdPaperLabel, thirdIsOffcutP, pattiP.t) + fromNoteP(fromP.t);
          return `
            <td colspan="2"><div class="pc-label">Paper &mdash; Brand</div><div class="pc-value pc-brand">${primaryOnlyHtml}</div></td>
            <td colspan="1" style="${extraCellStyle}">${extraLabel('2nd Paper')}<div class="pc-value pc-brand">${secondaryHtml}</div></td>
            <td colspan="1" style="${extraCellStyle}">${extraLabel('3rd Paper')}<div class="pc-value pc-brand">${thirdHtml}</div></td>
          `;
        })()}
      </tr>
      ${coatingRow}
      ${ctpRow}
      ${specialsBlock}
    </table>
    <table class="pp-table"${tightRows}>
      <tr>
        <th class="pp-row-label">Particulars</th>
        <th>Details</th>
        <th>Quantity</th>
        <th>Name</th>
        <th>Signature</th>
      </tr>
      ${partRows}
    </table>
    ${j.notes ? `<div style="margin-top:10px;font-size:9pt;"><b>Notes:</b> ${v(j.notes)}</div>` : ''}
    <div class="pc-sig">Signature: ____________________________</div>
    </div>
  `;
}

// Auto-shrink helper for the print card. Walks every .pc-value cell
// in #print-area and, whenever the text overflows its cell width,
// drops font-size step-by-step (0.5px at a time) until it fits or
// hits a floor. Prevents long Job Names / Company names / Brands
// from wrapping to a second line — the wrap is what shoves the
// bottom rows off the 12.5in sheet.
//
// #print-area is display:none in normal view, so we can't just read
// scrollWidth off the page. Temporarily reveal it off-screen at the
// exact print width (8.5in) so measurements match what the printer
// will actually see, then restore.
function fitPrintCardText() {
  const area = document.getElementById('print-area');
  if (!area) return;
  const prevStyle = area.getAttribute('style') || '';
  area.style.cssText = 'display:block !important;position:absolute;left:-99999px;top:0;width:8.5in;padding:0.22in 0.4in;box-sizing:border-box;font-family:Arial,sans-serif;visibility:hidden;';
  // Two families of cells auto-shrink:
  //   .pc-value                              — top-of-card typed values
  //   .pp-data-row td:not(.pp-row-label)     — DETAILS/QUANTITY/NAME/
  //                                            SIGNATURE cells in the
  //                                            particulars table (14pt
  //                                            base; long entries need
  //                                            to shrink instead of
  //                                            growing the 30px row).
  const vals = area.querySelectorAll('.pc-value, .pp-table .pp-data-row td:not(.pp-row-label)');
  vals.forEach(el => {
    // Baseline: whatever the stylesheet resolves to (accounts for the
    // !important rules on .pc-jobname / .pp-data-row etc.).
    const cs = window.getComputedStyle(el);
    const startPx = parseFloat(cs.fontSize);
    if (!isFinite(startPx) || startPx <= 0) return;
    let size = startPx;
    // Particulars values as on the screen (owner, 2026-11-27: "it should also get in print same"): a little smaller,
    // then onto more lines in the same cell - smaller again only while the row would grow past ~1.6 rows.
    if (el.closest('.pp-data-row')) {
      el.style.whiteSpace = 'nowrap';
      const mid = Math.max(9, startPx * 0.7);
      for (let i = 0; i < 40 && el.scrollWidth > el.clientWidth + 0.5 && size > mid; i++) { size -= 0.5; el.style.setProperty('font-size', size + 'px', 'important'); }
      if (el.scrollWidth <= el.clientWidth + 0.5) return;
      el.style.setProperty('white-space', 'normal', 'important');
      el.style.setProperty('overflow-wrap', 'anywhere', 'important');
      const rowMax = 48 * (el.rowSpan || 1);   // a merged cell spans two rows
      for (let i = 0; i < 40 && el.offsetHeight > rowMax && size > 7; i++) { size -= 0.5; el.style.setProperty('font-size', size + 'px', 'important'); }
      return;
    }
    const floor = Math.max(7, startPx * 0.55); // never below 55% or 7px
    const prevWhite = el.style.whiteSpace;
    el.style.whiteSpace = 'nowrap';
    // Print CSS uses !important on some pc-value rules, so we have
    // to force our shrunk size with !important too or it's ignored.
    for (let i = 0; i < 40 && el.scrollWidth > el.clientWidth + 0.5 && size > floor; i++) {
      size -= 0.5;
      el.style.setProperty('font-size', size + 'px', 'important');
    }
    // If we hit the floor and it STILL overflows, allow it to wrap
    // so nothing is clipped — better a two-line company than a
    // missing row at the bottom.
    if (el.scrollWidth > el.clientWidth + 0.5) {
      el.style.whiteSpace = prevWhite || '';
    }
  });
  // Restore the print-area's original (empty) inline style so the
  // print CSS block-rules apply cleanly for the actual print pass.
  area.setAttribute('style', prevStyle);
}

// Direct print — opens Chrome's print dialog with the card laid out
// for 8.5in × 12.5in paper. User should pick that same paper size in
// the print dialog for the cleanest result.
// The client's delivery date from the PO Register (owner, 2026-12-22), in red beside the job's own Deadline (the date
// we planned). Screen only.
// Called the Due date, in green (owner, 2026-12-22 - first "PO date" in red).
function poDueHtml(j, label) {
  if (!j || !j.po_due_date) return '';
  return `<span title="The client's delivery date - from the PO Register. The Deadline is the date we planned."><b>${esc(label || 'Due date')}</b> ${esc(fmtDMY(j.po_due_date))}</span>`;
}
// The PO's own date (owner, 2026-12-22): written when the PM adds the PO (today, or the day it came), in blue beside
// the job card's Date.
function poDateHtml(j, label) {
  if (!j || !j.po_date) return '';
  return `<span title="The PO's date - from the PO Register"><b>${esc(label || 'PO date')}</b> ${esc(fmtDMY(j.po_date))}</span>`;
}
async function printJobCard(id) {
  let j = jobs.find(x => x.id === id);
  if (!j) return;
  j = (await jobsWithLogs([j]))?.[0];   // the card's Ready to Deliver names come from the history
  if (!j) return;
  const _tPrint = performance.now();
  // Fire-and-forget: bump the server-side print count so the UI dot
  // flips on for everyone. Patch the local cache too so the dot
  // appears on this client without waiting for the next refresh.
  api('POST', `/api/jobs/${id}/printed`).then((row) => {
    if (!row) return;
    const idx = jobs.findIndex(x => x.id === id);
    if (idx >= 0) {
      jobs[idx] = { ...jobs[idx], print_count: row.print_count, last_printed_at: row.last_printed_at };
      if (mode === 'jobs') render();
    }
  }).catch(() => {});
  const area = document.getElementById('print-area');
  area.innerHTML = buildPrintCard(j);
  // Chrome sometimes ignores an @page rule that lives inside a
  // body-injected <style> tag — the print engine parses the head's
  // @page (A4 portrait) and never sees the 8.5×12.5 override. That's
  // what makes the bottom row(s) fall off the paper: content sized
  // for 12.5in overflows the 11.69in A4 sheet. Injecting the @page
  // directive into <head> BEFORE calling print() guarantees it's the
  // one the engine picks. Removed on afterprint so other flows keep
  // their own paper size.
  // Also nuke any leftover sticker page-rule (in case a previous
  // printStickers() cancel didn't clean up) — otherwise the wrong
  // @page could apply to this run and the printer could hang.
  document.querySelectorAll('#__stk-print-page').forEach(el => el.remove());
  let jcPageStyle = document.getElementById('__jc-print-page');
  if (!jcPageStyle) {
    jcPageStyle = document.createElement('style');
    jcPageStyle.id = '__jc-print-page';
    document.head.appendChild(jcPageStyle);
  }
  jcPageStyle.textContent = '@media print { @page { size: 8.5in 12.5in; margin: 0; } }';

  // Auto-shrink any .pc-value whose content overflows its cell so
  // long job names / companies stay on a single line instead of
  // wrapping and pushing rows off the bottom. Runs on the on-screen
  // rendered print-area before window.print(); scrollWidth /
  // clientWidth reads are only valid once the browser has laid the
  // element out, hence the small setTimeout below covers that too.
  fitPrintCardText();

  // Browsers print the document.title in the page header by default
  // ("Job Tracker Supreme Art"). Blank the title for the duration of
  // the print so the header is empty. Date + URL + page number can
  // ONLY be removed by the user unchecking "Headers and footers" in
  // Chrome's print dialog (More settings → Headers and footers).
  // Chrome remembers that choice across sessions, so it's a one-time
  // step per browser.
  const prevTitle = document.title;
  document.title = ' ';
  const restoreTitle = () => {
    document.title = prevTitle;
    if (jcPageStyle && jcPageStyle.parentNode) jcPageStyle.parentNode.removeChild(jcPageStyle);
    window.removeEventListener('afterprint', restoreTitle);
    clearTimeout(restoreFallback);
  };
  window.addEventListener('afterprint', restoreTitle);
  // Belt-and-braces: afterprint doesn't always fire (tab switch, killed
  // dialog). Force cleanup after 30s so the injected @page and blanked
  // title never linger and haunt the next print.
  const restoreFallback = setTimeout(restoreTitle, 30000);
  waitForPrintImages(area).then(() => {
    speedLog('Print job card E-' + id + ' (getting it ready)', performance.now() - _tPrint);
    window.print();
    setTimeout(() => { area.innerHTML = ''; document.title = prevTitle; }, 500);
  });
}

// Resolve once every <img> inside `root` has finished loading (or errored
// out) — never rejects, and never waits longer than 1200ms. window.print()
// races image decoding: if the browser hasn't finished fetching /logo.png
// by the time we call it, the printed sheet ships without the logo /
// watermark. This is the reason logos would randomly go missing on cold
// prints. Chrome's own print pipeline usually handles this for visible
// pages, but #print-area is display:none until we call print(), which
// suppresses eager image loads.
function waitForPrintImages(root, timeoutMs = 1200) {
  const imgs = [...(root ? root.querySelectorAll('img') : [])];
  if (!imgs.length) return Promise.resolve();
  const perImg = img => (img.complete && img.naturalWidth > 0)
    ? Promise.resolve()
    : new Promise(res => {
        const done = () => { img.removeEventListener('load', done); img.removeEventListener('error', done); res(); };
        img.addEventListener('load', done);
        img.addEventListener('error', done);
      });
  const all = Promise.all(imgs.map(perImg));
  const timeout = new Promise(res => setTimeout(res, timeoutMs));
  // Whichever resolves first — capped so a stuck fetch doesn't block print.
  return Promise.race([all, timeout]);
}

// Batch print — renders every ticked New Job into #print-area separated by
// forced page breaks and opens the print dialog once. Same @page override
// and title-blank trick as printJobCard() so headers/paper size behave.
// Fire-and-forget bumps print_count for each so the "printed" dot lights up.
async function printSelectedJobs() {
  const ids = Array.from(selectedNewJobIds);
  const list = await jobsWithLogs(ids.map(id => jobs.find(x => x.id === id)).filter(Boolean));
  if (!list || !list.length) return;
  // Bump each job's print count in parallel. Server just increments and
  // stamps last_printed_at — safe to fire concurrently. Local cache is
  // patched as each response lands so the dot flips on for this client.
  for (const j of list) {
    api('POST', `/api/jobs/${j.id}/printed`).then((row) => {
      if (!row) return;
      const idx = jobs.findIndex(x => x.id === j.id);
      if (idx >= 0) jobs[idx] = { ...jobs[idx], print_count: row.print_count, last_printed_at: row.last_printed_at };
    }).catch(() => {});
  }
  const area = document.getElementById('print-area');
  // Wrap each card in a div that forces a page break BEFORE (except the
  // first). page-break-before is more reliable than -after when the
  // trailing card has no content after it. Cards are self-contained: each
  // buildPrintCard() call emits its own <style> block plus the card html,
  // so styles apply globally and stacking multiple is safe.
  area.innerHTML = list.map((j, i) => `
    <div class="jc-batch-page" style="${i > 0 ? 'page-break-before: always; break-before: page;' : ''}">
      ${buildPrintCard(j)}
    </div>`).join('');
  // Same @page override printJobCard uses — Chrome sometimes ignores the
  // @page rule in a body-injected <style>, so plant it in <head> too.
  // Also nuke any leftover sticker page-rule from a cancelled sticker
  // print so the wrong paper size can't hijack this batch.
  document.querySelectorAll('#__stk-print-page').forEach(el => el.remove());
  let jcPageStyle = document.getElementById('__jc-print-page');
  if (!jcPageStyle) {
    jcPageStyle = document.createElement('style');
    jcPageStyle.id = '__jc-print-page';
    document.head.appendChild(jcPageStyle);
  }
  jcPageStyle.textContent = '@media print { @page { size: 8.5in 12.5in; margin: 0; } }';
  fitPrintCardText();
  const prevTitle = document.title;
  document.title = ' ';
  const restore = () => {
    document.title = prevTitle;
    if (jcPageStyle && jcPageStyle.parentNode) jcPageStyle.parentNode.removeChild(jcPageStyle);
    window.removeEventListener('afterprint', restore);
    clearTimeout(restoreFallback);
  };
  window.addEventListener('afterprint', restore);
  // Belt-and-braces: afterprint doesn't always fire — force cleanup
  // after 30s so the injected @page and blanked title never linger.
  const restoreFallback = setTimeout(restore, 30000);
  waitForPrintImages(area).then(() => {
    window.print();
    setTimeout(() => {
      area.innerHTML = '';
      document.title = prevTitle;
      // Clear the selection after a successful print so the operator
      // doesn't accidentally re-print the same batch on the next click.
      selectedNewJobIds.clear();
      if (mode === 'jobs') render();
    }, 500);
  });
}


async function exportCSV() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  await ensureJobsArchive();   // an export may span old jobs
  const header = ['Job ID','Job Code','Job Name','Client','Date Issued','Size/GSM','Ups','Sheets Qty','PO Qty','Type of Paper','Machine','Coatings','Priority','Ref/PO','Deadline','Delivered PO Qty','Printed UC Qty','Current Stage','Status','Created'];
  // Was exporting the raw `jobs` global — every job in the system,
  // ignoring the search box, every dropdown filter, the date range, and
  // even which tab (New/CTP/Pending/Active/Storage/Partial/Done/Blocked)
  // was open. sortJobsForView(getFiltered()) is the exact same call the
  // on-screen list itself renders from, so the export always matches
  // what's actually visible.
  const filtered = sortJobsForView(getFiltered());
  if (!filtered.length) { notify('Nothing to export — empty filter result.'); return; }
  const rows = filtered.map(j => {
    const coatings = Array.isArray(j.coatings) ? j.coatings.join('; ') : '';
    return [j.id, j.jobcode||'', j.name, j.client, j.dateissued||'', j.size||'', j.ups||'', j.sheets||'', j.qty||'', j.paper||'', j.machine||'', coatings, j.priority||'', j.ref||'', j.deadline||'', j.delqty||'', j.cartonqty||'', STAGES[j.stage_index||0]||'Delivered', isDone(j)?'Delivered':isBlocked(j)?'Blocked':'In Progress', j.created_at?new Date(j.created_at).toLocaleDateString('en-GB'):''];
  });
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = header.map((h,i) => ({ wch: Math.max(h.length, ...rows.map(r => String(r[i]||'').length)) + 2 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jobs');
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-jobs-${stamp}.xlsx`);
  notify('Exported!');
}

