import React, { useEffect, useRef, useState } from 'react';
import { fabric } from 'fabric';
import { Trash2, RotateCw, Plus, Save, Square, MousePointer2, Hash, Palette, Grid, LayoutTemplate, Printer, Ban, ZoomIn, ZoomOut, Maximize, ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCachedBranding } from '../../lib/branding';

// 사용 금지 좌석: 구역 색을 옅게(불투명) 칠함. 반투명이면 겹친 아래 좌석이 비쳐 색이 달라 보임
const paleColor = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#D1D1D6';
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c + (255 - c) * 0.55);
  return '#' + [mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
};
const seatFill = (zoneColor, disabled) => (disabled ? paleColor(zoneColor || '#5E5CE6') : (zoneColor || '#5E5CE6'));

// 사용 금지 좌석의 빨간 X 를 좌석 그리기의 일부로 그림
//  → 다른 좌석이 위에 겹치면 X 도 함께 가려짐 (예전에는 모든 좌석 위에 덧그려 아래 좌석 위로 X 가 올라왔음)
if (!fabric.Group.prototype.__seatDisabledX) {
  const drawObject = fabric.Group.prototype.drawObject;
  fabric.Group.prototype.drawObject = function (ctx) {
    drawObject.call(this, ctx);
    if (!this.data || this.data.type === 'structure' || !this.data.isDisabled) return;
    const w = this.width, h = this.height, ix = w * 0.15, iy = h * 0.15;
    ctx.save();
    ctx.strokeStyle = '#FF3B30';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + ix, -h / 2 + iy); ctx.lineTo(w / 2 - ix, h / 2 - iy);
    ctx.moveTo(w / 2 - ix, -h / 2 + iy); ctx.lineTo(-w / 2 + ix, h / 2 - iy);
    ctx.stroke();
    ctx.restore();
  };
  fabric.Group.prototype.__seatDisabledX = true;
}

// ---- 좌석 위치 정렬 계산 (화면과 무관한 순수 계산: 시험하기 쉽게 분리) ----
// items: [{ cx, cy }] 좌석 가운데 좌표 → 같은 순서로 정렬된 가운데 좌표
const ALIGN_LINK = 120;   // 가운데끼리 가로·세로 모두 이보다 가까우면 같은 묶음(블록)
const ALIGN_MERGE = 54;   // 줄 사이가 이보다 좁으면 다른 줄이 아니라 비뚤어진 것 → 좌석이 많은 줄로 합침
const ALIGN_TIGHT = 100;  // 줄 사이가 이보다 좁으면 기본 간격으로, 넓으면 일부러 띄운 통로로 보고 유지
const ALIGN_AISLE = 20;   // 통로 폭끼리 이만큼 안쪽으로 비슷하면 같은 폭으로 맞춤 (118·120·122 → 120)
function computeSeatAlignment(items, size = 72, step = 80) {
  const n = items.length;
  const median = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  // 1) 묶음 나누기
  const parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(items[i].cx - items[j].cx) < ALIGN_LINK && Math.abs(items[i].cy - items[j].cy) < ALIGN_LINK) {
      parent[find(i)] = find(j);
    }
  }
  const groups = new Map();
  items.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });

  // 2) 묶음마다 줄(세로 위치)·칸(가로 위치)을 찾아 맞춤
  const target = items.map(p => ({ cx: p.cx, cy: p.cy }));
  const gridOf = new Array(n);
  const findLines = (idx, key) => {
    const sorted = [...idx].sort((a, b) => items[a][key] - items[b][key]);
    let lines = [];
    sorted.forEach(i => {
      const v = items[i][key];
      const last = lines[lines.length - 1];
      if (last && v - median(last.members.map(m => items[m][key])) <= size / 2) last.members.push(i);
      else lines.push({ members: [i] });
    });
    lines.forEach(l => { l.pos = median(l.members.map(m => items[m][key])); });
    // 너무 가까운 두 줄은 좌석이 많은 줄로 합침 (좌석 한두 개가 어긋났다고 줄 전체를 밀지 않도록)
    for (;;) {
      let k = -1, gap = Infinity;
      for (let a = 1; a < lines.length; a++) {
        const g = lines[a].pos - lines[a - 1].pos;
        if (g < ALIGN_MERGE && g < gap) { gap = g; k = a; }
      }
      if (k < 0) break;
      const A = lines[k - 1], B = lines[k];
      const keep = B.members.length > A.members.length ? B : A;
      lines.splice(k - 1, 2, { members: [...A.members, ...B.members], pos: keep.pos });
    }
    return lines;
  };
  // 통로 폭 정리: 모든 묶음에서 통로(넓은 간격)를 모아 비슷한 폭끼리 한 값(가운데값)으로
  const aisleMap = (gaps) => {
    const s = [...gaps].sort((a, b) => a - b);
    const clusters = [];
    s.forEach(g => {
      const last = clusters[clusters.length - 1];
      if (last && g - median(last) <= ALIGN_AISLE) last.push(g); else clusters.push([g]);
    });
    return (g) => {
      const c = clusters.find(c => g >= c[0] && g <= c[c.length - 1]);
      return c ? Math.round(median(c)) : g;
    };
  };
  const lineSets = [...groups.values()].sort((a, b) => b.length - a.length)
    .map(idx => ({ idx, cy: findLines(idx, 'cy'), cx: findLines(idx, 'cx') }));
  const aisle = {};
  ['cy', 'cx'].forEach(key => {
    const gaps = [];
    lineSets.forEach(ls => ls[key].forEach((l, a) => {
      if (a > 0 && l.pos - ls[key][a - 1].pos >= ALIGN_TIGHT) gaps.push(l.pos - ls[key][a - 1].pos);
    }));
    aisle[key] = aisleMap(gaps);
  });
  const lineUp = (lines, key) => {
    const fixGap = (g) => (g < ALIGN_TIGHT ? step : aisle[key](g));
    // 좌석이 가장 많은 줄은 제자리, 나머지는 간격을 맞춰 차례로
    let anchor = 0;
    lines.forEach((l, a) => { if (l.members.length > lines[anchor].members.length) anchor = a; });
    const pos = lines.map(l => l.pos);
    const next = [...pos];
    for (let a = anchor + 1; a < lines.length; a++) {
      const g = pos[a] - pos[a - 1];
      next[a] = next[a - 1] + fixGap(g);
    }
    for (let a = anchor - 1; a >= 0; a--) {
      const g = pos[a + 1] - pos[a];
      next[a] = next[a + 1] - fixGap(g);
    }
    lines.forEach((l, a) => l.members.forEach(m => { target[m][key] = Math.round(next[a]); }));
    return next.map(Math.round);
  };
  // 큰 묶음부터 맞추고, 작은 묶음은 이미 맞춘 묶음의 줄·칸과 조금(20px 이내) 어긋나 있으면 통째로 옮겨 맞춤
  //  (통로 건너편 블록끼리도 줄이 이어지도록. 묶음 안의 간격은 그대로)
  const fixed = { cx: [], cy: [] };
  const snapGroup = (idx, key, lines) => {
    const deltas = [];
    lines.forEach(v => {
      let best = null;
      fixed[key].forEach(f => { if (best === null || Math.abs(f - v) < Math.abs(best)) best = f - v; });
      if (best !== null && best !== 0 && Math.abs(best) <= 20) deltas.push(best);
      if (best === 0) deltas.push(0);
    });
    const shift = deltas.length ? Math.round(median(deltas)) : 0;
    if (shift) idx.forEach(i => { target[i][key] += shift; });
    const moved = lines.map(v => v + shift);
    fixed[key].push(...moved);
    return moved;
  };
  lineSets.forEach(({ idx, cy, cx }) => {
    const ys = snapGroup(idx, 'cy', lineUp(cy, 'cy'));
    const xs = snapGroup(idx, 'cx', lineUp(cx, 'cx'));
    idx.forEach(i => { gridOf[i] = { xs, ys }; });
  });

  // 3) 겹친 좌석은 가장 가까운 빈칸으로 (적게 움직이는 좌석부터 자리를 잡음)
  const order = items.map((_, i) => i).sort((a, b) =>
    Math.hypot(target[a].cx - items[a].cx, target[a].cy - items[a].cy) -
    Math.hypot(target[b].cx - items[b].cx, target[b].cy - items[b].cy));
  const placed = [];
  const free = (c) => !placed.some(p => Math.abs(p.cx - c.cx) < size - 1 && Math.abs(p.cy - c.cy) < size - 1);
  const result = new Array(n);
  order.forEach(i => {
    let spot = target[i];
    if (!free(spot)) {
      const { xs, ys } = gridOf[i];
      const cxs = new Set(xs), cys = new Set(ys);
      for (let k = -3; k <= 3; k++) { cxs.add(spot.cx + k * step); cys.add(spot.cy + k * step); }
      let best = null, bestD = Infinity;
      cxs.forEach(cx => cys.forEach(cy => {
        const c = { cx, cy };
        if (!free(c)) return;
        // 가까운 칸 우선 · 같은 줄 옆자리를 위아래보다 조금 더 선호 · 기존 줄·칸 밖이면 덜 선호
        const d = Math.hypot(cx - items[i].cx, (cy - items[i].cy) * 1.2)
          + (xs.includes(cx) ? 0 : step / 2) + (ys.includes(cy) ? 0 : step / 2);
        if (d < bestD) { bestD = d; best = c; }
      }));
      if (best) spot = best;
    }
    placed.push(spot);
    result[i] = spot;
  });
  return result;
}

const FloorPlanEditor = () => {  const containerRef = useRef(null);
  const fabricRef = useRef(null);
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [seatNumber, setSeatNumber] = useState('');
  const [displayNumber, setDisplayNumber] = useState('');
  const [zoneName, setZoneName] = useState('A');
  const [zoneColor, setZoneColor] = useState('#5E5CE6');
  const [seatDisabled, setSeatDisabled] = useState(false);     // 좌석 사용 금지
  const [disabledReason, setDisabledReason] = useState('');
  
  // Style states for structures
  const [bgColor, setBgColor] = useState('#E5E5EA');
  const [strokeColor, setStrokeColor] = useState('#D1D1D6');
  const [textColor, setTextColor] = useState('#8E8E93');
  const [fontSize, setFontSize] = useState(12);
  
  const [zones, setZones] = useState([]);
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [creationMode, setCreationMode] = useState(null); // 'structure' or null
  const [drawStart, setDrawStart] = useState(null);
  const [tempRect, setTempRect] = useState(null);
  const [history, setHistory] = useState([]);
  const [printConfig, setPrintConfig] = useState({ paper: 'a4', orientation: 'portrait' });
  const [deletedIds, setDeletedIds] = useState([]);

  // 화면 이동 범위 제한: 배치(좌석·구조물) + '넓히기'로 늘린 편집 공간 바깥으로는 여백(PAN_MARGIN)까지만 이동
  //  · 끝에 닿으면 그쪽 가장자리에 화살표 → 누르면 그 방향으로 책상 5개 정도(EXPAND_STEP) 편집 공간이 늘어남
  //  · 늘린 공간에 좌석을 놓으면 배치 범위에 포함되어 계속 유지됨 (빈 채로 두면 다음에 열 때 원래대로)
  const PAN_MARGIN = 80;
  const SEAT_SIZE = 72;                     // 좌석(책상) 한 칸 크기
  const SEAT_STEP = 80;                     // 책상 1개(72) + 간격
  const EXPAND_STEP = SEAT_STEP * 5;        // 한 번 넓힐 때 책상 5개 정도
  const MIN_ZOOM = 0.2;
  const MAX_ZOOM = 2.5;
  const extraRef = useRef({ left: 0, right: 0, top: 0, bottom: 0 });
  const edgesRef = useRef('');
  const [edges, setEdges] = useState({ left: false, right: false, top: false, bottom: false });
  const [zoomPct, setZoomPct] = useState(100);

  const getLayoutBounds = (canvas) => {
    const objects = canvas.getObjects();
    if (objects.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    objects.forEach(obj => {
      const b = obj.getBoundingRect(true);
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.left + b.width);
      maxY = Math.max(maxY, b.top + b.height);
    });
    return { minX, minY, maxX, maxY };
  };

  // 편집 가능 영역 = 배치 범위 + 넓힌 만큼
  const getEditArea = (canvas) => {
    const b = getLayoutBounds(canvas);
    if (!b) return null;
    const x = extraRef.current;
    return { minX: b.minX - x.left, maxX: b.maxX + x.right, minY: b.minY - x.top, maxY: b.maxY + x.bottom };
  };

  const clampViewport = (canvas) => {
    const area = getEditArea(canvas);
    if (!area) {
      if (edgesRef.current) { edgesRef.current = ''; setEdges({ left: false, right: false, top: false, bottom: false }); }
      return;
    }
    const vpt = canvas.viewportTransform;
    const zoom = vpt[0] || 1;
    const viewW = canvas.getWidth();
    const viewH = canvas.getHeight();
    const rangeOf = (min, max, view) => {
      const a = PAN_MARGIN - min * zoom;          // 영역 왼쪽(위쪽) 끝이 여백 위치에 올 때
      const b = view - PAN_MARGIN - max * zoom;   // 영역 오른쪽(아래쪽) 끝이 여백 위치에 올 때
      return [Math.min(a, b), Math.max(a, b)];
    };
    const [loX, hiX] = rangeOf(area.minX, area.maxX, viewW);
    const [loY, hiY] = rangeOf(area.minY, area.maxY, viewH);
    vpt[4] = Math.min(Math.max(vpt[4], loX), hiX);
    vpt[5] = Math.min(Math.max(vpt[5], loY), hiY);
    // 끝에 닿았는지 (값이 클수록 왼쪽/위쪽을 보고 있음)
    const next = { left: vpt[4] >= hiX - 1, right: vpt[4] <= loX + 1, top: vpt[5] >= hiY - 1, bottom: vpt[5] <= loY + 1 };
    const key = JSON.stringify(next);
    if (key !== edgesRef.current) { edgesRef.current = key; setEdges(next); }
  };

  // 화살표: 그 방향으로 편집 공간 넓히고 화면도 그쪽으로 이동
  const expandArea = (dir) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    extraRef.current = { ...extraRef.current, [dir]: extraRef.current[dir] + EXPAND_STEP };
    const vpt = canvas.viewportTransform;
    const d = EXPAND_STEP * (vpt[0] || 1);
    if (dir === 'left') vpt[4] += d;
    if (dir === 'right') vpt[4] -= d;
    if (dir === 'top') vpt[5] += d;
    if (dir === 'bottom') vpt[5] -= d;
    clampViewport(canvas);
    canvas.setViewportTransform(vpt);
    canvas.requestRenderAll();
  };

  // 확대·축소 (기준점: 화면 가운데 또는 마우스 위치)
  const zoomAt = (factor, point) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, canvas.getZoom() * factor));
    canvas.zoomToPoint(point || new fabric.Point(canvas.getWidth() / 2, canvas.getHeight() / 2), next);
    clampViewport(canvas);
    canvas.setViewportTransform(canvas.viewportTransform);
    canvas.requestRenderAll();
    setZoomPct(Math.round(next * 100));
  };

  // 전체 보기: 배치 전체가 화면에 들어오게
  const fitLayout = () => {
    const canvas = fabricRef.current;
    const b = canvas && getLayoutBounds(canvas);
    if (!b) return;
    const pad = 40;
    const w = Math.max(1, b.maxX - b.minX);
    const h = Math.max(1, b.maxY - b.minY);
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((canvas.getWidth() - pad * 2) / w, (canvas.getHeight() - pad * 2) / h, 1.5)));
    canvas.setViewportTransform([z, 0, 0, z, canvas.getWidth() / 2 - (b.minX + w / 2) * z, canvas.getHeight() / 2 - (b.minY + h / 2) * z]);
    clampViewport(canvas);
    canvas.requestRenderAll();
    setZoomPct(Math.round(z * 100));
  };

  const centerLayout = (targetCanvas) => {
    const canvas = targetCanvas || fabricRef.current;
    if (!canvas) return;

    const objects = canvas.getObjects();
    if (objects.length === 0) return;

    // Calculate bounding box of all objects
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    objects.forEach(obj => {
        const bound = obj.getBoundingRect(true);
        minX = Math.min(minX, bound.left);
        minY = Math.min(minY, bound.top);
        maxX = Math.max(maxX, bound.left + bound.width);
        maxY = Math.max(maxY, bound.top + bound.height);
    });

    const layoutWidth = maxX - minX;
    const layoutHeight = maxY - minY;
    
    // Get current container size
    const vptWidth = containerRef.current?.clientWidth || canvas.getWidth();
    const vptHeight = containerRef.current?.clientHeight || canvas.getHeight();

    // Calculate viewport offset to center the layout
    // Center point of layout: (minX + layoutWidth/2)
    // Center point of screen: (vptWidth / 2)
    const z = canvas.getZoom() || 1;   // 확대·축소 배율 유지
    const offsetX = (vptWidth / 2) - (minX + layoutWidth / 2) * z;
    const offsetY = (vptHeight / 2) - (minY + layoutHeight / 2) * z;

    canvas.setViewportTransform([z, 0, 0, z, offsetX, offsetY]);
    clampViewport(canvas);
    canvas.requestRenderAll();
  };

  const saveToHistory = () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    
    // Use getObjects() but we need to deal with coordinates carefully
    // Since we now have a global coordinate system, obj.left/top ARE the true coordinates.
    const currentState = canvas.getObjects().map(obj => {
        const data = obj.data || {};
        return {
            id: data.id,
            seatNumber: data.seatNumber,
            displayNumber: data.displayNumber,
            zoneName: data.zoneName,
            zoneColor: data.zoneColor,
            pos_x: obj.left,
            pos_y: obj.top,
            width: obj.width,
            height: obj.height,
            label: data.label,
            type: data.type,
            rotation: obj.angle,
            globalNumber: data.globalNumber,
            isDisabled: !!data.isDisabled,
            disabledReason: data.disabledReason || null
        };
    });
    
    setHistory(prev => [...prev.slice(-19), currentState]); // Keep last 20 states
  };
  
  // Refs for event handlers
  const creationModeRef = useRef(null);
  const drawStartRef = useRef(null);
  const tempRectRef = useRef(null);
  const clipboardRef = useRef(null);

  // Sync state to ref for event handlers
  useEffect(() => {
    creationModeRef.current = creationMode;
    drawStartRef.current = drawStart;
    tempRectRef.current = tempRect;
  }, [creationMode, drawStart, tempRect]);

  useEffect(() => {
    fetchZones();
  }, []);

  const fetchZones = async () => {
    const { data } = await supabase.from('zones').select('*').eq('is_active', true).order('created_at', { ascending: true });
    if (data && data.length > 0) {
      setZones(data);
      setSelectedZoneId(data[0].id);
    }
  };

  useEffect(() => {
    if (!containerRef.current || !selectedZoneId) return;
    let isMounted = true;
    
    // Clean check
    if (fabricRef.current) {
      fabricRef.current.dispose();
    }

    // DOM Isolation: Manually create and append canvas
    containerRef.current.innerHTML = '';
    const canvasEl = document.createElement('canvas');
    containerRef.current.appendChild(canvasEl);

    const canvas = new fabric.Canvas(canvasEl, {
      width: containerRef.current.clientWidth,
      height: containerRef.current.clientHeight,
      backgroundColor: 'transparent',
      selection: true,
      // Ctrl(맥은 ⌘)·Shift + 좌클릭: 좌석을 하나씩 더하거나 빼며 여러 개 선택
      selectionKey: ['ctrlKey', 'metaKey', 'shiftKey'],
    });

    fabricRef.current = canvas;
    extraRef.current = { left: 0, right: 0, top: 0, bottom: 0 };   // 공간을 바꾸면 넓힌 편집 공간 초기화
    setZoomPct(100);

    // 사용 금지 좌석: 빨간 X 표시 (좌석 위에 덧그림 → 이동·회전·확대해도 따라감)
    canvas.on('after:render', () => {
      const ctx = canvas.getContext();
      // 넓힌 편집 공간을 점선으로 표시
      const x = extraRef.current;
      if (x.left || x.right || x.top || x.bottom) {
        const area = getEditArea(canvas);
        if (area) {
          const v = canvas.viewportTransform;
          ctx.save();
          ctx.setLineDash([8, 6]);
          ctx.strokeStyle = '#AEAEB2';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(area.minX * v[0] + v[4], area.minY * v[3] + v[5], (area.maxX - area.minX) * v[0], (area.maxY - area.minY) * v[3]);
          ctx.restore();
        }
      }
      // (사용 금지 좌석의 빨간 X 는 좌석 자체 그리기에서 그림: 파일 위쪽 drawObject 참고)
    });

    // Resize Observer for Auto-Centering
    const resizeObserver = new ResizeObserver(() => {
        if (!containerRef.current || !fabricRef.current) return;
        const width = containerRef.current.clientWidth;
        const height = containerRef.current.clientHeight;
        
        fabricRef.current.setDimensions({ width, height });
        centerLayout(fabricRef.current);
    });
    resizeObserver.observe(containerRef.current);

    const loadSeats = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('seats')
        .select('*')
        .eq('zone_id', selectedZoneId)
        .order('global_number', { ascending: true });
      
      if (!isMounted) return;

      if (error) {
        console.error('Error loading seats:', error);
      } else if (data && data.length > 0) {
        if (fabricRef.current) fabricRef.current.clear();
        
        // Filter valid data
        const validSeats = data.filter(s => typeof s.pos_x === 'number' && typeof s.pos_y === 'number');
        
        validSeats.forEach(s => {
          renderSeat(s);
          // Ensuring clean state on load
          const obj = fabricRef.current.getObjects().find(o => o.data.id === s.id);
          if (obj) {
             delete obj.data.isDirty;
          }
        });

        // Initial Centering
        setTimeout(() => {
            if (isMounted) centerLayout(fabricRef.current);
        }, 100);

        fabricRef.current.renderAll();
      } else {
        if (fabricRef.current) {
          fabricRef.current.clear();
        }
      }
      setLoading(false);
    };

    loadSeats();

    canvas.on('mouse:down', (options) => {
      // 1. Structure Creation Mode
      if (creationModeRef.current === 'structure') {
        // Disable selection during creation
        canvas.selection = false;
          
        const pointer = canvas.getPointer(options.e);
        setDrawStart({ x: pointer.x, y: pointer.y });
        
        const rect = new fabric.Rect({
          left: pointer.x,
          top: pointer.y,
          width: 0,
          height: 0,
          fill: '#E5E5EA', // Light gray standard
          stroke: '#C7C7CC',
          strokeWidth: 1,
          opacity: 0.7
        });
        canvas.add(rect);
        setTempRect(rect);
        return; // Skip other interactions
      }

      // 2. Normal Mode
      // Pan if background is clicked (no target)
      if (!options.target) {
        canvas.isDragging = true;
        canvas.selection = true;
        canvas.lastPosX = options.e.clientX || options.e.touches?.[0]?.clientX;
        canvas.lastPosY = options.e.clientY || options.e.touches?.[0]?.clientY;
      } else {
        // Capture state BEFORE modification for undo
        saveToHistory();
      }
    });

    const undo = async () => {
      if (history.length === 0) return;
      
      const prevState = history[history.length - 1];
      const newHistory = history.slice(0, -1);
      setHistory(newHistory);
      
      // Use setDeletedIds to revert deletedIds if needed? 
      // Actually, maintaining deletedIds history is complex. 
      // For now, simpler undo just restores visual state. 
      // Ideally, history should store the entire state including deletedIds.
      // But let's keep it simple: Just Restore Canvas. DB is untouched.

      // 1. Re-render canvas
      fabricRef.current.clear();
      prevState.forEach(s => {
        renderSeat({
          id: s.id,
          seat_number: s.seatNumber,
          display_number: s.displayNumber,
          zone_name: s.zoneName,
          zone_color: s.zoneColor,
          pos_x: s.pos_x,
          pos_y: s.pos_y,
          width: s.width,
          height: s.height,
          label: s.label,
          type: s.type,
          rotation: s.rotation,
          global_number: s.globalNumber,
          is_disabled: s.isDisabled,
          disabled_reason: s.disabledReason
        });
      });
    };

    const copy = () => {
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
         // Include 'data' in cloning
         activeObject.clone((cloned) => {
            clipboardRef.current = cloned;
         }, ['data']);
      }
    };

    const paste = () => {
      if (!clipboardRef.current || !fabricRef.current) return;
      const canvas = fabricRef.current; 

      saveToHistory();
      
      try {
        // CRITICAL: Second argument ['data'] ensures custom data is preserved!
        clipboardRef.current.clone((clonedObj) => {
            if (!canvas.getElement() || !canvas.contextContainer) return;

            canvas.discardActiveObject();
            
            clonedObj.set({
                left: clonedObj.left + 20,
                top: clonedObj.top + 20,
                evented: true,
            });
            
            if (clonedObj.type === 'activeSelection') {
                const newObjects = [];
                
                clonedObj.forEachObject((obj) => {
                    const newId = crypto.randomUUID();
                    let isStructure = obj.data?.type === 'structure';
                    if (!isStructure && obj.data?.label) isStructure = true;
                    
                    const baseData = obj.data || {};
                    
                    if (isStructure) {
                        delete baseData.zoneName;
                        delete baseData.zoneColor;
                        delete baseData.displayNumber;
                    }

                    obj.set('data', { 
                      ...baseData, 
                      id: newId, 
                      isDirty: true,
                      type: isStructure ? 'structure' : 'seat',
                      seatNumber: baseData.seatNumber || (isStructure ? `STR_${newId.slice(-8)}` : '0')
                    });
                    
                    if (!isStructure) lockSeatSize(obj);
                    canvas.add(obj);
                    newObjects.push(obj);
                });
                
                const selection = new fabric.ActiveSelection(newObjects, { canvas: canvas });
                canvas.setActiveObject(selection);
                selection.setCoords();
                
            } else {
                 const newId = crypto.randomUUID();
                 let isStructure = clonedObj.data?.type === 'structure';
                 if (!isStructure && clonedObj.data?.label) isStructure = true;
                 
                 if (isStructure) {
                     const currentLabel = clonedObj.data?.label || '구조물';
                     const newName = prompt('복사된 공간요소 이름', currentLabel);
                     if (newName) {
                          clonedObj.data = { ...clonedObj.data, label: newName, type: 'structure' };
                          const textObj = clonedObj.getObjects().find(o => o.type === 'i-text');
                          if (textObj) textObj.set('text', newName);
                     }
                 }
                 
                 const baseData = clonedObj.data || {};
                 if (isStructure) {
                     delete baseData.zoneName;
                     delete baseData.zoneColor;
                     delete baseData.displayNumber;
                 }

                 clonedObj.set('data', { 
                     ...baseData, 
                     id: newId, 
                     isDirty: true, 
                     type: isStructure ? 'structure' : 'seat',
                     seatNumber: isStructure 
                          ? `STR_${newId.slice(-8)}` 
                          : (baseData.seatNumber || '0') 
                 });
                 
                 if (!isStructure) lockSeatSize(clonedObj);
                 canvas.add(clonedObj);
                 canvas.setActiveObject(clonedObj);
            }
            
            canvas.requestRenderAll();
        }, ['data']);
      } catch (err) {
        console.error('Error pasting objects:', err);
      }
    };

    // Keyboard Listener
    const handleKeyDown = (e) => {
      // Undo: Ctrl+Z
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        undo();
      }
      // Copy: Ctrl+C
      if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        // checks if focused on input to avoid messing up text editing
        if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
           e.preventDefault();
           copy();
        }
      }
      // Paste: Ctrl+V
      if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
           e.preventDefault();
           paste();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    canvas.on('mouse:move', (options) => {
      if (creationModeRef.current === 'structure' && drawStartRef.current && tempRectRef.current) {
        const pointer = canvas.getPointer(options.e);
        const start = drawStartRef.current;
        const rect = tempRectRef.current;

        const w = Math.abs(pointer.x - start.x);
        const h = Math.abs(pointer.y - start.y);
        
        const left = Math.min(pointer.x, start.x);
        const top = Math.min(pointer.y, start.y);

        rect.set({ width: w, height: h, left: left, top: top });
        canvas.requestRenderAll();
        return;
      }

      if (canvas.isDragging) {
        const e = options.e;
        const clientX = e.clientX || e.touches?.[0]?.clientX;
        const clientY = e.clientY || e.touches?.[0]?.clientY;
        
        const vpt = canvas.viewportTransform;
        vpt[4] += clientX - canvas.lastPosX;
        vpt[5] += clientY - canvas.lastPosY;
        clampViewport(canvas);
        canvas.requestRenderAll();
        canvas.lastPosX = clientX;
        canvas.lastPosY = clientY;
      }
    });

    canvas.on('mouse:wheel', (opt) => {
      // Ctrl(⌘)+휠, 노트북 터치패드 두 손가락 벌리기 → 확대·축소
      if (opt.e.ctrlKey || opt.e.metaKey) {
        zoomAt(Math.pow(0.999, opt.e.deltaY), new fabric.Point(opt.e.offsetX, opt.e.offsetY));
        opt.e.preventDefault();
        opt.e.stopPropagation();
        return;
      }
      const vpt = canvas.viewportTransform;
      // 휠: 위아래 / Shift+휠·트랙패드 좌우: 옆으로
      if (opt.e.shiftKey && !opt.e.deltaX) vpt[4] -= opt.e.deltaY;
      else { vpt[4] -= opt.e.deltaX || 0; vpt[5] -= opt.e.deltaY; }
      clampViewport(canvas);
      canvas.setViewportTransform(vpt);
      canvas.requestRenderAll();
      opt.e.preventDefault();
      opt.e.stopPropagation();
    });

     // Handle scaling - keep text consistent size (Visual only)
     // Handle scaling - keep text consistent size (Visual only)
     // Generalized for BOTH structure and seat types
     canvas.on('object:scaling', (e) => {
       const target = e.target;
       if (!target) return;
       
       // Apply to any group with data (Structure or Seat)
       if (target.data) {
          const textObj = target.getObjects().find(o => o.type === 'i-text');
          if (textObj) {
             // Inversely scale text to counteract group scaling
             textObj.set({
                scaleX: 1 / target.scaleX,
                scaleY: 1 / target.scaleY
             });
          }
       }
     });
 
     // Double-Click to Edit Text
     canvas.on('mouse:dblclick', (e) => {
        const target = e.target;
        if (!target || !target.data) return; 
        
        const type = target.data.type;
        if (type !== 'seat' && type !== 'structure') return;

        const textObj = target.getObjects().find(o => o.type === 'i-text');
        if (!textObj) return;

        saveToHistory();

        // 1. Save Group Data
        const groupData = { ...target.data };
        const groupLeft = target.left;
        const groupTop = target.top;
        const groupAngle = target.angle;
        
        // 2. Temporarily Release Group to Edit Text
        target._restoreObjectsState();
        canvas.remove(target);
        
        target.getObjects().forEach(obj => {
            canvas.add(obj);
            if (obj === textObj) {
                canvas.setActiveObject(obj);
                obj.enterEditing();
                obj.selectAll();
            }
        });
        
        canvas.requestRenderAll();

        // 3. Regroup on Exit
        textObj.on('editing:exited', () => {
             const newLabel = textObj.text;
             if (type === 'structure') groupData.label = newLabel;
             if (type === 'seat') groupData.displayNumber = newLabel;

             const rect = target.getObjects().find(o => o.type === 'rect');
             const items = [rect, textObj];
             
             items.forEach(i => canvas.remove(i));
             
             const newGroup = new fabric.Group(items, {
                 left: groupLeft,
                 top: groupTop,
                 angle: groupAngle,
                 hasControls: true,
                 lockRotation: false,
                 subTargetCheck: true 
             });
             
             newGroup.data = groupData;
             newGroup.data.isDirty = true;

             if (type === 'seat') {
                 newGroup.set({
                    borderColor: groupData.zoneColor || '#5E5CE6',
                    cornerColor: 'white',
                    cornerStrokeColor: '#F57C00',
                    transparentCorners: false,
                 });
             } else {
                 newGroup.set({
                     borderColor: '#007AFF',
                     cornerColor: 'white',
                     cornerStrokeColor: '#007AFF',
                     transparentCorners: false
                 });
             }
             
             canvas.add(newGroup);
             canvas.setActiveObject(newGroup);
             canvas.requestRenderAll();
             
             textObj.off('editing:exited');
        });
     });

     canvas.on('mouse:up', () => {
       if (creationModeRef.current === 'structure' && tempRectRef.current) {
         const rect = tempRectRef.current;
         const width = rect.width;
         const height = rect.height;
         const left = rect.left;
         const top = rect.top;
 
         // Minimal size check
         if (width > 20 && height > 20) {
           setTimeout(() => {
              const name = prompt('공간요소 이름 (예: 출입문, 벽, 책상)', '구조물');
              
              // Final Cleanup after prompt
              canvas.remove(rect);
              setTempRect(null);
              setDrawStart(null);
              setCreationMode(null);

              if (name) {
                saveToHistory();
                createStructure(left, top, width, height, name);
              }
           }, 50);
         } else {
           // If too small, just cleanup immediately
           canvas.remove(rect);
           setTempRect(null);
           setDrawStart(null);
           setCreationMode(null);
         }
         return;
       }
 
       if (canvas.isDragging) {
         clampViewport(canvas);
         canvas.setViewportTransform(canvas.viewportTransform);
         canvas.isDragging = false;
       }
     });
 
      canvas.on('selection:created', (e) => {
        const selected = e.selected;
        if (selected.length === 1) {
          const obj = selected[0];
          setSelectedSeat(obj);
          if (obj.data?.type === 'structure') {
            setBgColor(obj.data.bgColor || '#E5E5EA');
            setStrokeColor(obj.data.strokeColor || '#D1D1D6');
            setTextColor(obj.data.textColor || '#8E8E93');
            setFontSize(obj.data.fontSize || 12);
          } else {
            setSeatNumber(obj.data?.seatNumber || '');
            setDisplayNumber(obj.data?.displayNumber || '');
            setZoneName(obj.data?.zoneName || 'A');
            setZoneColor(obj.data?.zoneColor || '#5E5CE6');
            setSeatDisabled(!!obj.data?.isDisabled);
            setDisabledReason(obj.data?.disabledReason || '');
          }
        } else {
          setSelectedSeat(null);
        }
      });
      
      canvas.on('selection:updated', (e) => {
        const selected = e.selected;
        if (selected.length === 1) {
          const obj = selected[0];
          setSelectedSeat(obj);
          if (obj.data?.type === 'structure') {
            setBgColor(obj.data.bgColor || '#E5E5EA');
            setStrokeColor(obj.data.strokeColor || '#D1D1D6');
            setTextColor(obj.data.textColor || '#8E8E93');
            setFontSize(obj.data.fontSize || 12);
          } else {
            setSeatNumber(obj.data?.seatNumber || '');
            setDisplayNumber(obj.data?.displayNumber || '');
            setZoneName(obj.data?.zoneName || 'A');
            setZoneColor(obj.data?.zoneColor || '#5E5CE6');
            setSeatDisabled(!!obj.data?.isDisabled);
            setDisabledReason(obj.data?.disabledReason || '');
          }
        } else {
          setSelectedSeat(null);
        }
      });
  
      canvas.on('selection:cleared', () => {
        setSelectedSeat(null);
        setSeatNumber('');
        setDisplayNumber('');
        setSeatDisabled(false);
        setDisabledReason('');
        setBgColor('#E5E5EA');
        setStrokeColor('#D1D1D6');
        setTextColor('#8E8E93');
        setFontSize(12);
      });
 
     canvas.on('object:modified', async (e) => {
       const target = e.target;
       if (!target) return;
       clampViewport(canvas);   // 배치 범위가 바뀌었을 수 있음 → 화살표 표시 갱신
 
       const objectsToUpdate = target.type === 'activeSelection' 
         ? target.getObjects() 
         : [target];
 
       // Start of "Bake Scale" Logic
       objectsToUpdate.forEach(obj => {
         // 좌석은 크기가 고정(72×72) → 크기 보정을 하지 않음
         //  (예전에는 드래그할 때마다 테두리 두께만큼 커지고 번호 위치·크기가 바뀌었음)
         if (obj.data && obj.data.type !== 'structure') {
             if (obj.scaleX !== 1 || obj.scaleY !== 1) obj.set({ scaleX: 1, scaleY: 1 });
         } else if (obj.data) {
             // Bake scale into width/height
             const scaledWidth = obj.width * obj.scaleX;
             const scaledHeight = obj.height * obj.scaleY;
             
             obj.set({
                 width: scaledWidth,
                 height: scaledHeight,
                 scaleX: 1,
                 scaleY: 1
             });
             
             // Reset text scale to 1 (since group scale is now 1)
             const textObj = obj.getObjects().find(o => o.type === 'i-text');
             if (textObj) {
                 textObj.set({ scaleX: 1, scaleY: 1 });
                 
                 // Type-specific positioning
                 if (obj.data?.type === 'structure') {
                     // Center for structures
                     textObj.set({
                         left: 0,
                         top: 0,
                         originX: 'center',
                         originY: 'center'
                     });
                 } else {
                     // Top-Left for seats (with padding)
                     // Group center is (0,0). Top-Left is (-w/2, -h/2).
                     textObj.set({
                         left: -scaledWidth / 2 + 6,
                         top: -scaledHeight / 2 + 6,
                         originX: 'left',
                         originY: 'top'
                     });
                 }

                  // Also resize the background rect
                  const rect = obj.getObjects().find(o => o.type === 'rect');
                  if (rect) {
                      rect.set({ width: scaledWidth, height: scaledHeight });
                      // Center relative to group (Fabric groups are center-origin)
                      rect.set({
                         left: -scaledWidth / 2,
                         top: -scaledHeight / 2
                      });
                  }
                 
                 obj.addWithUpdate(); // Recalculate group coords
             }
          }
          
          if (obj.data) obj.data.isDirty = true;
       });
       // End of "Bake Scale" Logic
 
       // Explicit Save Mode: No DB calls here.
     });

    return () => {
      isMounted = false;
      window.removeEventListener('keydown', handleKeyDown);
      canvas.dispose();
      fabricRef.current = null;
    };
  }, [selectedZoneId]); // Re-run when zone changes

  const createStructure = (x, y, w, h, label) => {
    const rect = new fabric.Rect({
      fill: bgColor,
      width: w,
      height: h,
      stroke: strokeColor,
      strokeWidth: 1,
    });

    const text = new fabric.IText(label, {
      fontSize: fontSize,
      originX: 'center', originY: 'center',
      left: w / 2, top: h / 2,
      fill: textColor,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter', fontWeight: 'bold',
      selectable: false,
    });
    
    const newId = crypto.randomUUID();

    const group = new fabric.Group([rect, text], {
      left: x,
      top: y,
      originX: 'left',
      originY: 'top',
      perPixelTargetFind: true,
      data: { 
        id: newId, 
        type: 'structure',
        label: label,
        width: w, 
        height: h,
        bgColor,
        strokeColor,
        textColor,
        fontSize,
        isDirty: true,
        seatNumber: `STR_${newId.slice(-8)}`
      }
    });

    fabricRef.current.add(group);
    fabricRef.current.setActiveObject(group);
  };

  // 좌석 한 칸 (불러오기·새로 추가 모두 같은 모양: 72×72, 번호는 좌측 상단 12px)
  //  · 좌석은 크기를 바꾸지 않음 (크기 조절 잠금) → 드래그해도 크기·번호가 그대로
  const buildSeatGroup = (label, fill, options) => {
    const seat = new fabric.Rect({
      fill,
      width: SEAT_SIZE,
      height: SEAT_SIZE,
      rx: 6, ry: 6,
      stroke: 'rgba(255,255,255,0.1)',
      strokeWidth: 2,
    });
    const text = new fabric.IText(label, {
      fontSize: 12,
      left: 6, top: 6,
      fill: '#ffffff',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter', fontWeight: '900',
      selectable: false,
    });
    const group = new fabric.Group([seat, text], {
      originX: 'left',
      originY: 'top',
      perPixelTargetFind: true,
      ...options,
    });
    return lockSeatSize(group);
  };

  // 좌석 크기 조절 잠금 (회전 손잡이만 남김) - 붙여넣기한 좌석에도 사용
  const lockSeatSize = (group) => {
    group.set({ lockScalingX: true, lockScalingY: true });
    group.setControlsVisibility({ tl: false, tr: false, bl: false, br: false, ml: false, mr: false, mt: false, mb: false });
    return group;
  };

  const renderSeat = (seatData) => {
    if (seatData.type === 'structure') {
      const rect = new fabric.Rect({
        fill: seatData.bg_color || '#E5E5EA',
        width: seatData.width || 72,
        height: seatData.height || 72,
        stroke: seatData.stroke_color || '#D1D1D6',
        strokeWidth: 1,
      });

      const text = new fabric.IText(seatData.label || '구조물', {
        fontSize: seatData.font_size || 12,
        originX: 'center', originY: 'center',
        left: (seatData.width || 72) / 2, top: (seatData.height || 72) / 2,
        fill: seatData.text_color || '#8E8E93',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter', fontWeight: 'bold',
        selectable: false,
      });

      const group = new fabric.Group([rect, text], {
        id: seatData.id,
        left: seatData.pos_x,
        top: seatData.pos_y,
        originX: 'left',
        originY: 'top',
        angle: seatData.rotation,
        perPixelTargetFind: true,
        data: { 
          id: seatData.id, 
          type: 'structure',
          label: seatData.label,
          width: seatData.width,
          height: seatData.height,
          bgColor: seatData.bg_color,
          strokeColor: seatData.stroke_color,
          textColor: seatData.text_color,
          fontSize: seatData.font_size
        }
      });
      fabricRef.current.add(group);
      return;
    }

    // Standard Seat Rendering
    const group = buildSeatGroup(seatData.display_number || seatData.seat_number, seatFill(seatData.zone_color, seatData.is_disabled), {
      left: seatData.pos_x,
      top: seatData.pos_y,
      angle: seatData.rotation,
      data: {
        id: seatData.id, 
        type: 'seat',
        seatNumber: seatData.seat_number, 
        displayNumber: seatData.display_number,
        zoneName: seatData.zone_name,
        zoneColor: seatData.zone_color,
        globalNumber: seatData.global_number,
        isDisabled: !!seatData.is_disabled,
        disabledReason: seatData.disabled_reason || null
      }
    });

    fabricRef.current.add(group);
  };

  const updateSeatProperties = () => {
    if (selectedSeat) {
      saveToHistory();
      
      if (selectedSeat.data?.type === 'structure') {
        selectedSeat.set('data', {
          ...selectedSeat.data,
          bgColor,
          strokeColor,
          textColor,
          fontSize,
          isDirty: true
        });

        const rect = selectedSeat.getObjects().find(obj => obj.type === 'rect');
        if (rect) {
          rect.set({ fill: bgColor, stroke: strokeColor });
        }

        const textObj = selectedSeat.getObjects().find(obj => obj.type === 'i-text');
        if (textObj) {
          textObj.set({ fill: textColor, fontSize: fontSize });
        }
      } else {
        selectedSeat.set('data', { 
          ...selectedSeat.data, 
          seatNumber, 
          displayNumber, 
          zoneName, 
          zoneColor,
          isDisabled: seatDisabled,
          disabledReason: seatDisabled ? (disabledReason.trim() || null) : null,
          isDirty: true
        });
        selectedSeat.set('opacity', 1);
        
        const rect = selectedSeat.getObjects().find(obj => obj.type === 'rect');
        if (rect) rect.set('fill', seatFill(zoneColor, seatDisabled));
        selectedSeat.set('dirty', true);   // 저장된 그림(캐시)을 다시 그려 X 표시 반영

        const textObj = selectedSeat.getObjects().find(obj => obj.type === 'i-text');
        if (textObj) textObj.set('text', displayNumber);
      }
      
      // 적용 후 선택 해제 → 속성 창 닫힘 (저장은 위쪽 '저장' 버튼)
      fabricRef.current.discardActiveObject();
      fabricRef.current.renderAll();
      setSelectedSeat(null);
    }
  };

  const addSeat = () => {
    saveToHistory();
    const nextNum = fabricRef.current.getObjects().filter(o => o.data?.type !== 'structure').length + 1;
    const sName = `${nextNum}`;

    // 지금 보고 있는 화면 가운데에 추가 (다른 좌석과 겹치면 조금씩 옆으로)
    const cv = fabricRef.current;
    const vpt = cv.viewportTransform;
    const z = vpt[0] || 1;
    let px = Math.round((cv.getWidth() / 2 - vpt[4]) / z - 36);
    let py = Math.round((cv.getHeight() / 2 - vpt[5]) / z - 36);
    const occupiedAt = (x, y) => cv.getObjects().some(o => {
      const r = o.getBoundingRect(true);
      return x < r.left + r.width && x + 72 > r.left && y < r.top + r.height && y + 72 > r.top;
    });
    for (let i = 0; i < 30 && occupiedAt(px, py); i++) px += SEAT_STEP;

    const group = buildSeatGroup(sName, zoneColor, {
      left: px, top: py,
      data: {
        id: crypto.randomUUID(),
        type: 'seat',
        seatNumber: sName, 
        zoneName, 
        zoneColor,
        isDirty: true // Mark as dirty for alignment
      }
    });

    fabricRef.current.add(group);
    fabricRef.current.setActiveObject(group);
  };

  const deleteSelected = async () => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const activeObject = canvas.getActiveObject();
    if (activeObject) {
      saveToHistory(); // Save state before deletion
      
      const objectsToDelete = activeObject.type === 'activeSelection' 
          ? activeObject.getObjects() 
          : [activeObject];
      
      const idsToDelete = [];

      objectsToDelete.forEach(obj => {
          const id = obj.data?.id;
          if (id && id.length > 20) {
            idsToDelete.push(id);
          }
      });
      
      setDeletedIds(prev => [...prev, ...idsToDelete]);
      
      canvas.discardActiveObject();
      objectsToDelete.forEach(obj => canvas.remove(obj));
      canvas.requestRenderAll();
      setSelectedSeat(null);
    }
  };

  const autoReorder = () => {
    saveToHistory();
    const objects = fabricRef.current.getObjects();
    const zones = ['A', 'B', 'C'];
    
    let globalCounter = 1;

    zones.forEach(z => {
      // Filter objects by zone and sort by Y then X
      const zoneSeats = objects
        .filter(obj => obj.data?.zoneName === z && obj.data?.type !== 'structure')
        .sort((a, b) => {
          if (Math.abs(a.top - b.top) < 20) return a.left - b.left;
          return a.top - b.top;
        });

      zoneSeats.forEach((seat, index) => {
        const localNum = index + 1;
        const displayNum = `${z}-${localNum.toString().padStart(2, '0')}`;
        
        seat.set('data', { 
          ...seat.data, 
          seatNumber: localNum.toString(),
          displayNumber: displayNum,
          globalNumber: globalCounter++
        });

        const textObj = seat.getObjects().find(obj => obj.type === 'i-text');
        if (textObj) textObj.set('text', displayNum);
      });
    });

    fabricRef.current.renderAll();
  };

  const rotateSelected = () => {
    const activeObject = fabricRef.current.getActiveObject();
    if (activeObject) {
      saveToHistory();
      activeObject.rotate(((activeObject.angle || 0) + 90) % 360);
      fabricRef.current.renderAll();
    }
  };

    // Load Seats Function
    const loadSeats = async () => {
      setLoading(true);
      const { data, error } = await supabase.from('seats').select('*').order('global_number', { ascending: true });
      if (error) {
        console.error('Error loading seats:', error);
      } else if (data && data.length > 0) {
        if (fabricRef.current) fabricRef.current.clear();
        
        // Horizontal centering
        const minX = Math.min(...data.map(s => s.pos_x));
        const maxX = Math.max(...data.map(s => s.pos_x + (s.width || 72)));
        const layoutWidth = maxX - minX;
        const offsetX = (1000 - layoutWidth) / 2 - minX;

        // Vertical dynamic height with 20px padding
        const minY = Math.min(...data.map(s => s.pos_y));
        const maxY = Math.max(...data.map(s => s.pos_y + (s.height || 72)));
        const layoutHeight = maxY - minY;
        const offsetY = 20 - minY;
        const totalHeight = layoutHeight + 40;

        fabricRef.current.setDimensions({ width: 1000, height: totalHeight });

        data.forEach(s => {
          renderSeat({
            ...s,
            pos_x: s.pos_x + offsetX,
            pos_y: s.pos_y + offsetY
          });
          // Ensuring clean state on load
          const obj = fabricRef.current.getObjects().find(o => o.data.id === s.id);
          if (obj) {
             delete obj.data.isDirty;
          }
        });
      }
      setLoading(false);
    };

    // Expose loadSeats to component scope via ref or just define it here? 
    // Since we are inside the component but outside useEffect, we need to be careful with dependencies if we move it up.
    // Actually, simplifying: I will attach it to a ref to be callable, or just trigger a re-mount?
    // Better: Move loadSeats OUT of useEffect entirely, and wrap in useCallback?
    // But loadSeats uses 'fabricRef.current', so it's fine.
    
    // We can't easily move it out without refactoring the whole component structure.
    // Instead, I will duplicate the refresh logic in saveLayout or just set a flag? 
    // No, I'll attach it to the canvas ref for hacky access or just reload the page?
    // Let's go with a cleaner approach: Define loadSeats in the component body (using useCallback) and call it in useEffect.
    
    // HOWEVER, for this tool call, I am editing the block that *contains* saveLayout. 
    // I need to change saveLayout AND make sure it can reload.
    // Since I can't easily move loadSeats from lines 66-103 in this single Replace block (it's too far away), 
    // I will rewrite saveLayout to just reload via window.location.reload() for now as a fallback? 
    // No, that's bad. 
    // I will implement a "reload" trigger state.
    
    // Actually, I can just re-fetch the data in saveLayout same way loadSeats does. It's redundant but safe.
    
    // Print Logic (Duplicated from AttendanceManager for consistency)
    const handlePrintSeatMap = async () => {
      if (!fabricRef.current) return;
      setLoading(true);
  
      try {
        const canvas = fabricRef.current;
        const objects = canvas.getObjects();
        
        if (objects.length === 0) {
          alert("출력할 요소가 없습니다.");
          setLoading(false);
          return;
        }
  
        // 1. Save current viewport and reset to identity to capture FULL map regardless of zoom/pan
        const originalVpt = canvas.viewportTransform;
        canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
  
        // 2. Calculate bounding box of ALL elements in absolute coordinates
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        
        objects.forEach(obj => {
            if (!obj.visible || obj.opacity === 0) return;
            // Exclude invisible interactive layers (transparent fill, no stroke, no text)
            if ((!obj.fill || obj.fill === 'transparent') && (!obj.stroke || obj.stroke === 'transparent') && !obj.text) return;
            
            // getBoundingRect() returns coordinates in global standard system (since we reset viewport)
            let bound = obj.getBoundingRect();
            
            minX = Math.min(minX, bound.left);
            minY = Math.min(minY, bound.top);
            maxX = Math.max(maxX, bound.left + bound.width);
            maxY = Math.max(maxY, bound.top + bound.height);
        });
  
        // Add a small safety buffer for strokes/shadows
        const buffer = 20;
        const contentX = minX - buffer;
        const contentY = minY - buffer;
        const contentWidth = (maxX - minX) + (buffer * 2);
        const contentHeight = (maxY - minY) + (buffer * 2);
  
        // 3. Capture high-res image
        const imgData = canvas.toDataURL({
          format: 'png',
          left: contentX,
          top: contentY,
          width: contentWidth,
          height: contentHeight,
          multiplier: 3 
        });
  
        // 4. Restore original viewport
        canvas.setViewportTransform(originalVpt);
  
        // 3. Setup Paper Dimensions
        const { paper, orientation } = printConfig;
        const paperWidth = paper === 'b4' ? 257 : 210;
        const paperHeight = paper === 'b4' ? 364 : 297;
        
        const pageWidth = orientation === 'landscape' ? paperHeight : paperWidth;
        const pageHeight = orientation === 'landscape' ? paperWidth : paperHeight;
  
        const marginTop = 20;
        const marginSides = 20;
        const marginBottom = 20;
  
        // 4. Create and inject hidden iframe for printing
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);
  
        const zoneName = zones.find(z => z.id === selectedZoneId)?.name || '';
        const dateStr = new Date().toISOString().split('T')[0];
        
        // Construct Print Document
        const doc = iframe.contentWindow.document;
        doc.open();
        doc.write(`
          <html>
            <head>
              <title>좌석 배치표 - ${zoneName}</title>
              <style>
                @page {
                  size: ${paper} ${orientation};
                  margin: 0;
                }
                html, body {
                  margin: 0;
                  padding: 0;
                  width: 100%;
                  height: 100vh;
                  background: white;
                  -webkit-print-color-adjust: exact;
                  overflow: hidden !important;
                }
                .print-container {
                  width: 100%;
                  height: 100vh;
                  padding: ${marginTop}mm ${marginSides}mm ${marginBottom}mm ${marginSides}mm;
                  box-sizing: border-box;
                  display: flex;
                  flex-direction: column;
                  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                  overflow: hidden !important;
                  background: white;
                }
                .header {
                  flex-shrink: 0;
                  display: flex;
                  justify-content: space-between;
                  align-items: flex-end;
                  border-bottom: 2px solid #1C1C1E;
                  padding-bottom: 3mm; /* Reduced padding */
                  margin-bottom: 2mm; /* Reduced margin */
                }
                .header h1 {
                  margin: 0;
                  font-size: 16pt; /* Slightly smaller to save space */
                  font-weight: 900;
                  letter-spacing: -1px;
                  color: #1C1C1E;
                }
                .header .info {
                  text-align: right;
                }
                .header .info .zone {
                  font-size: 10pt;
                  font-weight: 800;
                  color: #F57C00;
                  margin: 0;
                }
                .header .info .date {
                  font-size: 8pt;
                  color: #8E8E93;
                  margin: 0;
                }
                /* Content area strictly confined to remaining space */
                .content {
                  flex: 1;
                  display: flex;
                  justify-content: center; /* Center */
                  align-items: center;
                  min-height: 0;
                  padding: 0; /* Remove arbitrary padding to maximize scale */
                  margin: 0;
                  overflow: hidden;
                }
                /* Image autoscaling using object-fit */
                .content img {
                  width: 100%;
                  height: 100%;
                  object-fit: contain;
                  object-position: center; /* Center image */
                  display: block;
                }
                .footer {
                  flex-shrink: 0;
                  margin-top: 1mm; /* Reduced margin */
                  text-align: center;
                  border-top: 1px solid #F2F2F7;
                  padding-top: 2mm;
                }
                .footer p {
                  margin: 0;
                  font-size: 7pt;
                  color: #AEAEB2;
                  font-weight: bold;
                  letter-spacing: 1px;
                }
              </style>
            </head>
            <body>
              <div class="print-container">
                <div class="header">
                  <h1>좌석 배치표</h1>
                  <div class="info">
                    <p class="zone">${zoneName}</p>
                    <p class="date">${dateStr} 기준</p>
                  </div>
                </div>
                <div class="content">
                  <img src="${imgData}" />
                </div>
                <div class="footer">
                  <p>${getCachedBranding().schoolName} ${getCachedBranding().cafeName} 운영 시스템</p>
                </div>
              </div>
            </body>
          </html>
        `);
        doc.close();
  
        // Trigger print from the iframe
        const triggerPrint = () => {
          const frameWin = iframe.contentWindow;
          frameWin.focus();
          // Slightly wait for image rendering inside the iframe
          setTimeout(() => {
            frameWin.print();
            // Cleanup
            setTimeout(() => {
              document.body.removeChild(iframe);
              setLoading(false);
            }, 1000);
          }, 800);
        };
  
        // Ensure the image inside the iframe is also ready
        const printImg = doc.querySelector('img');
        if (printImg.complete) {
          triggerPrint();
        } else {
          printImg.onload = triggerPrint;
        }
  
      } catch (err) {
        console.error("Print generation failed:", err);
        alert("인쇄 준비 중 오류가 발생했습니다.");
        setLoading(false);
      }
    };
  
    const saveLayout = async () => {
    setLoading(true);

    try {
      // 1. Process Deletions First
      if (deletedIds.length > 0) {
          const { error: deleteError } = await supabase
            .from('seats')
            .delete()
            .in('id', deletedIds);
          
          if (deleteError) {
              console.error('Error deleting items:', deleteError);
              throw deleteError;
          }
      }

      // 2. Process Upserts (Updates + Inserts)
      const objects = fabricRef.current.getObjects();
      const existingItems = [];
      const newItems = [];

      objects.forEach(obj => {
        // Calculate true visual dimensions including scale
        const finalWidth = Math.round(obj.getScaledWidth());
        const finalHeight = Math.round(obj.getScaledHeight());
        
        // Ensure seatNumber fallback (same robustness as before)
        const isStructure = obj.data?.type === 'structure';
        const sNum = obj.data?.seatNumber || (isStructure ? `STR_${obj.data.id.slice(-8)}` : '0');

        const payload = {
          zone_id: selectedZoneId, // CRITICAL: Link to selected zone
          pos_x: Math.round(obj.left), 
          pos_y: Math.round(obj.top), 
          rotation: Math.round(obj.angle || 0),
          // Common data
          type: obj.data?.type || 'seat',
          // Structure specific
          width: finalWidth, 
          height: finalHeight,
          label: obj.data?.label || null,
          bg_color: obj.data?.bgColor || null,
          stroke_color: obj.data?.strokeColor || null,
          text_color: obj.data?.textColor || null,
          font_size: obj.data?.fontSize || null,
          // Seat specific
          seat_number: sNum,
          display_number: obj.data?.displayNumber || null,
          zone_name: obj.data?.zoneName || null,
          zone_color: obj.data?.zoneColor || null,
          global_number: obj.data?.globalNumber || null,
          // 사용 금지 (구조물은 항상 false)
          is_disabled: !isStructure && !!obj.data?.isDisabled,
          disabled_reason: (!isStructure && obj.data?.isDisabled) ? (obj.data?.disabledReason || null) : null
        };

        if (obj.data?.id && obj.data.id.length > 20) {
          payload.id = obj.data.id;
          existingItems.push(payload);
        } else {
          // Should not happen often now that we init UUIDs, but fallback
          newItems.push(payload);
        }
      });

      // Batch Upsert Existing
      if (existingItems.length > 0) {
        const { error } = await supabase.from('seats').upsert(existingItems);
        if (error) throw error;
      }

      // Batch Insert New
      if (newItems.length > 0) {
        const { error } = await supabase.from('seats').insert(newItems);
        if (error) throw error;
      }

      alert('저장되었습니다.');
      
      // Clear dirty flags & deletedIds
      setDeletedIds([]);
      fabricRef.current.getObjects().forEach(obj => {
        if (obj.data) delete obj.data.isDirty;
      });
      
      // Reload to ensure sync
      window.location.reload();

    } catch (error) {
      console.error('Error saving layout:', error);
      alert('저장 실패: ' + (error.message || error.details || JSON.stringify(error)));
    } finally {
      setLoading(false);
    }
  };

  // 위치 정렬: 모든 좌석을 반듯하게
  //  · 살짝 돌아간 좌석은 가장 가까운 90° 단위로 바로 세움 (가운데 기준이라 자리는 그대로)
  //  · 붙어 있는 좌석 묶음(블록)마다 줄·칸을 찾아 한 줄로 맞추고, 좁거나 겹친 간격은 기본 간격(책상 + 8px)으로
  //  · 넓게 띄운 통로는 그대로, 겹친 좌석은 가장 가까운 빈칸으로
  //  · 구조물은 예전처럼 옮긴 것만 가까운(30px 이내) 줄·칸에 맞춤
  const alignPositions = () => {
    saveToHistory();
    // 여러 개를 선택한 채면 좌표가 선택 묶음 기준(상대값)이라 계산이 틀어짐 → 선택을 풀어 실제 좌표로
    fabricRef.current.discardActiveObject();
    const objects = fabricRef.current.getObjects();
    const THRESHOLD = 30; // Pixel threshold to consider aligned

    const isSeat = (o) => o.data && o.data.type !== 'structure';
    const seats = objects.filter(isSeat);

    seats.forEach(o => {
      const angle = (((Math.round((o.angle || 0) / 90) * 90) % 360) + 360) % 360;
      if (angle !== (o.angle || 0)) {
        const c = o.getCenterPoint();
        o.set('angle', angle);
        o.setPositionByOrigin(c, 'center', 'center');
      }
      o.setCoords();
    });

    const items = seats.map(o => { const c = o.getCenterPoint(); return { cx: c.x, cy: c.y }; });
    const targets = computeSeatAlignment(items, SEAT_SIZE, SEAT_STEP);
    seats.forEach((o, i) => {
      o.setPositionByOrigin(new fabric.Point(targets[i].cx, targets[i].cy), 'center', 'center');
      o.setCoords();
      if (o.data) delete o.data.isDirty;
    });
    const dirtyObjs = objects.filter(o => o.data?.isDirty && !isSeat(o));
    const cleanObjs = objects.filter(o => !o.data?.isDirty);

    // Extract anchor coordinates
    const anchorXs = cleanObjs.map(o => Math.round(o.left));
    const anchorYs = cleanObjs.map(o => Math.round(o.top));

    dirtyObjs.forEach(obj => {
      let currentX = obj.left;
      let currentY = obj.top;

      // 1. Align Vertically (Snap X to nearest Anchor Column)
      let bestX = currentX;
      let minDistX = Infinity;
      
      anchorXs.forEach(ax => {
        const dist = Math.abs(currentX - ax);
        if (dist < THRESHOLD && dist < minDistX) {
          minDistX = dist;
          bestX = ax;
        }
      });
      
      if (minDistX < THRESHOLD) {
        obj.set('left', bestX);
      }

      // 2. Align Horizontally (Snap Y to nearest Anchor Row)
      let bestY = currentY;
      let minDistY = Infinity;
      
      anchorYs.forEach(ay => {
        const dist = Math.abs(currentY - ay);
        if (dist < THRESHOLD && dist < minDistY) {
          minDistY = dist;
          bestY = ay;
        }
      });
      
      if (minDistY < THRESHOLD) {
        obj.set('top', bestY);
      }
      
      obj.setCoords();
    });

    fabricRef.current.renderAll();
  };

  return (
    <div className="flex flex-col w-full h-full mx-auto leading-normal overflow-hidden relative bg-[#F2F2F7]">
      {loading && (
        <div className="absolute inset-0 bg-white/60 backdrop-blur-xs z-50 flex items-center justify-center pointer-events-none">
          <div className="w-8 h-8 border-3 border-ios-indigo border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}
      
      {/* Top Unified Toolbar */}
      <div className="bg-white/80 backdrop-blur-md border-b border-black/5 p-4 flex items-center justify-between shadow-xs z-30">
        <div className="flex items-center gap-4">
          {/* Zone Selection Buttons */}
          <div className="flex gap-1">
            {zones.map(z => (
              <button
                key={z.id}
                onClick={() => setSelectedZoneId(z.id)}
                className={`px-5 py-2 rounded-apple-md text-[11px] font-black transition-all border ${
                  selectedZoneId === z.id 
                    ? 'bg-[#1C1C1E] text-white border-[#1C1C1E] shadow-xs' 
                    : 'bg-white text-ios-gray border-gray-100 hover:text-[#1C1C1E] hover:border-gray-200'
                }`}
              >
                {z.name}
              </button>
            ))}
          </div>

          <div className="h-6 w-px bg-gray-200 mx-2" />

          {/* Action Tools */}
          <div className="flex items-center gap-1.5">
            <button 
              onClick={addSeat} 
              className="flex items-center gap-2 bg-ios-indigo text-white px-4 py-2 rounded-apple-md text-[11px] font-black hover:bg-ios-indigo/90 transition-all ios-tap shadow-xs shadow-ios-indigo/20"
            >
              <Plus className="w-3.5 h-3.5" />
              좌석 추가
            </button>
            <button 
              onClick={() => setCreationMode(prev => prev === 'structure' ? null : 'structure')} 
              className={`flex items-center gap-2 px-4 py-2 rounded-apple-md text-[11px] font-black transition-all border ios-tap ${
                creationMode === 'structure' 
                  ? 'bg-[#1C1C1E] text-white border-[#1C1C1E]' 
                  : 'bg-white text-ios-gray border-gray-100 hover:bg-gray-50'
              }`}
            >
              <LayoutTemplate className="w-3.5 h-3.5" />
              공간요소 추가
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button 
            onClick={autoReorder}
            className="p-2.5 rounded-apple-md bg-white border border-gray-100 text-ios-amber hover:bg-ios-amber/5 transition-all ios-tap group"
            title="번호 자동 정렬"
          >
            <Hash className="w-4 h-4 group-hover:scale-110 transition-transform" />
          </button>
          <button 
            onClick={alignPositions}
            className="p-2.5 rounded-apple-md bg-white border border-gray-100 text-ios-emerald hover:bg-ios-emerald/5 transition-all ios-tap group"
            title="위치 정렬"
          >
            <Grid className="w-4 h-4 group-hover:scale-110 transition-transform" />
          </button>
          
          <div className="h-6 w-px bg-gray-200 mx-2" />
          
          <button 
            onClick={saveLayout} 
            disabled={loading}
            className="flex items-center gap-2 bg-[#1C1C1E] text-white px-5 py-2.5 rounded-apple-md text-[12px] font-black hover:bg-black transition-all ios-tap disabled:opacity-50 shadow-lg shadow-black/5"
          >
            <Save className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            레이아웃 저장
          </button>
          
          <button 
            onClick={handlePrintSeatMap} 
            disabled={loading}
            className="flex items-center gap-2 bg-white text-[#1C1C1E] px-5 py-2.5 rounded-apple-md text-[12px] font-black border border-gray-200 hover:bg-gray-50 transition-all ios-tap disabled:opacity-50 shadow-xs ml-2"
          >
            <Printer className={`w-4 h-4 ${loading ? 'animate-pulse' : ''}`} />
            좌석표 인쇄
          </button>
        </div>
      </div>

      <div className="flex-1 w-full relative overflow-hidden bg-white">
        {/* Creation Mode Indicator Overlay */}
        {creationMode === 'structure' && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-[#1C1C1E]/80 backdrop-blur-lg px-6 py-2.5 rounded-full border border-white/10 shadow-xl pointer-events-none animate-spring-up">
            <span className="text-white text-[11px] font-black tracking-tight">드래그하여 공간요소 영역을 지정하세요</span>
          </div>
        )}

        {/* 끝에 닿으면 그 방향으로 편집 공간 넓히기 */}
        {edges.left && (
          <button onClick={() => expandArea('left')} title="왼쪽으로 공간 넓히기 (책상 5개 정도)"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1 px-2 py-3 rounded-2xl bg-ios-indigo text-white shadow-xl hover:bg-ios-indigo/90 ios-tap">
            <ChevronLeft className="w-5 h-5" /><span className="text-[10px] font-black [writing-mode:vertical-rl]">넓히기</span>
          </button>
        )}
        {edges.right && (
          <button onClick={() => expandArea('right')} title="오른쪽으로 공간 넓히기 (책상 5개 정도)"
            className={`absolute top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1 px-2 py-3 rounded-2xl bg-ios-indigo text-white shadow-xl hover:bg-ios-indigo/90 ios-tap ${selectedSeat ? 'right-76' : 'right-3'}`}>
            <ChevronRight className="w-5 h-5" /><span className="text-[10px] font-black [writing-mode:vertical-rl]">넓히기</span>
          </button>
        )}
        {edges.top && (
          <button onClick={() => expandArea('top')} title="위쪽으로 공간 넓히기 (책상 5개 정도)"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-4 py-2 rounded-2xl bg-ios-indigo text-white shadow-xl hover:bg-ios-indigo/90 ios-tap">
            <ChevronUp className="w-5 h-5" /><span className="text-[11px] font-black">위로 넓히기</span>
          </button>
        )}
        {edges.bottom && (
          <button onClick={() => expandArea('bottom')} title="아래쪽으로 공간 넓히기 (책상 5개 정도)"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-4 py-2 rounded-2xl bg-ios-indigo text-white shadow-xl hover:bg-ios-indigo/90 ios-tap">
            <ChevronDown className="w-5 h-5" /><span className="text-[11px] font-black">아래로 넓히기</span>
          </button>
        )}

        {/* 확대·축소 */}
        <div className="absolute left-4 bottom-4 z-30 flex items-center gap-1 bg-white/90 backdrop-blur border border-gray-100 rounded-2xl shadow-lg p-1">
          <button onClick={() => zoomAt(1 / 1.2)} className="p-2 rounded-xl hover:bg-gray-100" title="축소 (Ctrl+휠)"><ZoomOut className="w-4 h-4 text-[#1C1C1E]" /></button>
          <span className="w-12 text-center text-[11px] font-black text-ios-gray tabular-nums">{zoomPct}%</span>
          <button onClick={() => zoomAt(1.2)} className="p-2 rounded-xl hover:bg-gray-100" title="확대 (Ctrl+휠)"><ZoomIn className="w-4 h-4 text-[#1C1C1E]" /></button>
          <button onClick={fitLayout} className="flex items-center gap-1 px-2.5 py-2 rounded-xl hover:bg-gray-100 text-[11px] font-black text-[#1C1C1E]" title="배치 전체가 보이게"><Maximize className="w-3.5 h-3.5" /> 전체 보기</button>
        </div>

        {/* Canvas Host */}
        <div className="w-full h-full flex flex-col">
          <div 
            ref={containerRef} 
            className="flex-1 h-full relative overflow-hidden cursor-grab active:cursor-grabbing touch-none select-none scrollbar-hide"
          />
        </div>

        {/* Floating Inspector (Context Sensitive) */}
        <div className={`absolute top-6 right-6 w-72 transition-all duration-500 ease-apple-out z-40 ${
          selectedSeat ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}>
          <div className="glass-material rounded-apple-xl border border-white/40 shadow-2xl p-6 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-black uppercase tracking-[0.2em] text-ios-indigo">속성 설정</h3>
              <div className="flex gap-1.5">
                <button 
                  onClick={rotateSelected} 
                  className="p-2 rounded-apple-md bg-white/50 hover:bg-white text-ios-indigo transition-all shadow-xs border border-white/40"
                  title="90도 회전"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button 
                  onClick={deleteSelected} 
                  className="p-2 rounded-apple-md bg-ios-rose/5 hover:bg-ios-rose text-ios-rose hover:text-white transition-all shadow-xs border border-ios-rose/10"
                  title="삭제"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            
            {selectedSeat?.data?.type !== 'structure' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1">Display No</label>
                    <input 
                      type="text"
                      value={displayNumber}
                      onChange={(e) => setDisplayNumber(e.target.value)}
                      className="w-full bg-white/80 border border-white/60 rounded-sm p-2.5 text-xs font-black text-[#1C1C1E] focus:ring-1 focus:ring-ios-indigo"
                      placeholder="예: A-01"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1">Zone</label>
                    <select 
                      value={zoneName}
                      onChange={(e) => setZoneName(e.target.value)}
                      className="w-full bg-white/80 border border-white/60 rounded-sm p-2.5 text-xs font-black text-[#1C1C1E] focus:ring-1 focus:ring-ios-indigo appearance-none"
                    >
                      <option value="A">Zone A</option>
                      <option value="B">Zone B</option>
                      <option value="C">Zone C</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1 flex items-center gap-1.5">
                    <Palette className="w-2.5 h-2.5" /> Zone Color
                  </label>
                  <div className="flex gap-2">
                    <input 
                      type="color" 
                      value={zoneColor}
                      onChange={(e) => setZoneColor(e.target.value)}
                      className="w-10 h-10 bg-transparent border-0 rounded-sm cursor-pointer overflow-hidden p-0 shadow-xs"
                    />
                    <input 
                      type="text" 
                      value={zoneColor.toUpperCase()}
                      onChange={(e) => setZoneColor(e.target.value)}
                      className="flex-1 bg-white/80 border border-white/60 rounded-sm p-2.5 text-[10px] font-black text-[#1C1C1E]"
                    />
                  </div>
                </div>

                <div className={`rounded-[10px] border p-3 space-y-2 transition-colors ${seatDisabled ? 'bg-ios-rose/10 border-ios-rose/30' : 'bg-white/60 border-white/60'}`}>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className={`flex items-center gap-1.5 text-[11px] font-black ${seatDisabled ? 'text-ios-rose' : 'text-[#1C1C1E]'}`}>
                      <Ban className="w-3.5 h-3.5" /> 사용 금지
                    </span>
                    <span className="relative inline-flex">
                      <input
                        type="checkbox"
                        className="sr-only peer"
                        checked={seatDisabled}
                        onChange={(e) => setSeatDisabled(e.target.checked)}
                      />
                      <span className="w-9 h-5 bg-gray-200 rounded-full peer-checked:bg-ios-rose transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
                    </span>
                  </label>
                  {seatDisabled && (
                    <input
                      type="text"
                      value={disabledReason}
                      onChange={(e) => setDisabledReason(e.target.value)}
                      placeholder="사유 (선택, 예: 의자 파손)"
                      className="w-full bg-white/90 border border-ios-rose/20 rounded-sm p-2 text-[11px] font-bold text-[#1C1C1E] focus:ring-1 focus:ring-ios-rose"
                    />
                  )}
                  <p className="text-[10px] font-bold text-ios-gray leading-snug">
                    좌석은 지도에 그대로 두고 X 표시만 합니다. 학생은 이 좌석을 고를 수 없습니다. '변경 적용' 후 '저장'을 눌러야 반영됩니다.
                  </p>
                </div>

                <div className="pt-2">
                  <button 
                    onClick={updateSeatProperties}
                    className="w-full bg-ios-indigo text-white py-3 rounded-apple-md font-black text-[11px] shadow-lg shadow-ios-indigo/20 ios-tap"
                  >
                    변경 적용
                  </button>
                  <button 
                    onClick={() => setSelectedSeat(null)}
                    className="w-full mt-2 text-ios-gray py-2 font-bold text-[10px] hover:text-[#1C1C1E] transition-colors"
                  >
                    속성창 닫기
                  </button>
                </div>
              </div>
            ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1 flex items-center gap-1.5">
                      배경색
                    </label>
                    <div className="flex gap-2">
                      <input 
                        type="color" 
                        value={bgColor}
                        onChange={(e) => setBgColor(e.target.value)}
                        className="w-10 h-10 bg-transparent border-0 rounded-sm cursor-pointer"
                      />
                      <input 
                        type="text" 
                        value={bgColor.toUpperCase()}
                        onChange={(e) => setBgColor(e.target.value)}
                        className="flex-1 bg-white/80 border border-white/60 rounded-sm p-2.5 text-[10px] font-black"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1">테두리색</label>
                    <div className="flex gap-2">
                      <input 
                        type="color" 
                        value={strokeColor}
                        onChange={(e) => setStrokeColor(e.target.value)}
                        className="w-10 h-10 bg-transparent border-0 rounded-sm cursor-pointer"
                      />
                      <input 
                        type="text" 
                        value={strokeColor.toUpperCase()}
                        onChange={(e) => setStrokeColor(e.target.value)}
                        className="flex-1 bg-white/80 border border-white/60 rounded-sm p-2.5 text-[10px] font-black"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1">글자색</label>
                    <div className="flex gap-2">
                      <input 
                        type="color" 
                        value={textColor}
                        onChange={(e) => setTextColor(e.target.value)}
                        className="w-10 h-10 bg-transparent border-0 rounded-sm cursor-pointer"
                      />
                      <input 
                        type="text" 
                        value={textColor.toUpperCase()}
                        onChange={(e) => setTextColor(e.target.value)}
                        className="flex-1 bg-white/80 border border-white/60 rounded-sm p-2.5 text-[10px] font-black"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest px-1">글자 크기 ({fontSize}px)</label>
                    <input 
                      type="range"
                      min="6"
                      max="48"
                      value={fontSize}
                      onChange={(e) => setFontSize(parseInt(e.target.value))}
                      className="w-full"
                    />
                  </div>

                  <div className="pt-2">
                    <button 
                      onClick={updateSeatProperties}
                      className="w-full bg-ios-indigo text-white py-3 rounded-apple-md font-black text-[11px] shadow-lg"
                    >
                      스타일 적용
                    </button>
                    <button 
                      onClick={() => setSelectedSeat(null)}
                      className="w-full mt-2 text-ios-gray py-2 font-bold text-[10px]"
                    >
                      닫기
                    </button>
                  </div>
                </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloorPlanEditor;
