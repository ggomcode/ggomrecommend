import React, { useEffect, useRef, useState } from 'react';
import { Clock, Check, X } from 'lucide-react';

/**
 * 시간 선택 팝오버
 * - 버튼을 누르면 [오전/오후] [시] [분] 드롭다운이 열립니다.
 * - 각 드롭다운 위에서 마우스 휠을 굴려도 값이 바뀝니다.
 * - '확인'을 눌러야 값이 반영되고, '취소' 또는 바깥 클릭이면 변경 없이 닫힙니다.
 * value / onChange 형식: 'HH:MM:SS' (24시간제). 'HH:MM' 도 읽을 수 있습니다.
 */

const MINUTE_STEP = 5;

const parse = (value) => {
    const [h, m] = String(value || '09:00').split(':').map(Number);
    const hour24 = Number.isFinite(h) ? h : 9;
    return {
        ampm: hour24 < 12 ? 'AM' : 'PM',
        hour12: hour24 % 12 === 0 ? 12 : hour24 % 12,
        minute: Number.isFinite(m) ? m : 0,
    };
};

const to24 = ({ ampm, hour12, minute }) => {
    const h = (hour12 % 12) + (ampm === 'PM' ? 12 : 0);
    return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
};

export const formatKoreanTime = (value) => {
    if (!value) return '시간 선택';
    const { ampm, hour12, minute } = parse(value);
    return `${ampm === 'AM' ? '오전' : '오후'} ${hour12}:${String(minute).padStart(2, '0')}`;
};

// 마우스 휠로 값을 한 칸씩 바꾸는 드롭다운
const WheelSelect = ({ value, options, onChange, label }) => {
    const ref = useRef(null);
    const latest = useRef({ value, options, onChange });
    latest.current = { value, options, onChange };

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const onWheel = (e) => {
            e.preventDefault();   // 페이지 스크롤 대신 값 변경
            const { value: v, options: opts, onChange: change } = latest.current;
            const idx = opts.findIndex(o => o.value === v);
            const next = Math.min(opts.length - 1, Math.max(0, idx + (e.deltaY > 0 ? 1 : -1)));
            if (next !== idx) change(opts[next].value);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, []);

    return (
        <label className="flex flex-col gap-1">
            <span className="text-[10px] font-black text-ios-gray">{label}</span>
            <select
                ref={ref}
                value={value}
                onChange={(e) => {
                    const opt = options.find(o => String(o.value) === e.target.value);
                    if (opt) onChange(opt.value);
                }}
                className="text-base font-black text-[#1C1C1E] bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 focus:ring-0 focus:border-ios-indigo cursor-pointer"
            >
                {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
        </label>
    );
};

const TimePickerPopover = ({ value, onChange, label }) => {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(parse(value));

    const openPicker = () => {
        setDraft(parse(value));
        setOpen(true);
    };

    const confirm = () => {
        onChange(to24(draft));
        setOpen(false);
    };

    const ampmOptions = [{ value: 'AM', label: '오전' }, { value: 'PM', label: '오후' }];
    const hourOptions = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1}시` }));
    const minuteValues = Array.from({ length: 60 / MINUTE_STEP }, (_, i) => i * MINUTE_STEP);
    if (!minuteValues.includes(draft.minute)) minuteValues.push(draft.minute);
    const minuteOptions = minuteValues.sort((a, b) => a - b)
        .map(m => ({ value: m, label: `${String(m).padStart(2, '0')}분` }));

    return (
        <div className="relative">
            <button
                type="button"
                onClick={openPicker}
                className="flex items-center gap-2 text-sm font-black text-[#1C1C1E] bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-lg px-3 py-1.5 transition-colors"
            >
                <Clock className="w-3.5 h-3.5 text-ios-gray" />
                {formatKoreanTime(value)}
            </button>

            {open && (
                <>
                    {/* 바깥 클릭 시 변경 없이 닫기 */}
                    <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
                    <div className="absolute left-0 top-full mt-2 z-50 bg-white border border-gray-200 rounded-2xl shadow-2xl p-4 w-[300px]">
                        <p className="text-xs font-black text-[#1C1C1E] mb-3">{label || '시간'} 선택</p>
                        <div className="grid grid-cols-3 gap-2">
                            <WheelSelect label="오전/오후" value={draft.ampm} options={ampmOptions}
                                onChange={(v) => setDraft(d => ({ ...d, ampm: v }))} />
                            <WheelSelect label="시" value={draft.hour12} options={hourOptions}
                                onChange={(v) => setDraft(d => ({ ...d, hour12: v }))} />
                            <WheelSelect label="분" value={draft.minute} options={minuteOptions}
                                onChange={(v) => setDraft(d => ({ ...d, minute: v }))} />
                        </div>
                        <p className="text-[10px] font-bold text-ios-gray mt-2">
                            드롭다운을 누르거나, 위에 마우스를 올리고 휠을 굴려 고르세요.
                        </p>
                        <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100">
                            <span className="text-sm font-black text-ios-indigo">{formatKoreanTime(to24(draft))}</span>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setOpen(false)}
                                    className="flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-bold text-ios-gray bg-gray-100 hover:bg-gray-200">
                                    <X className="w-3.5 h-3.5" /> 취소
                                </button>
                                <button type="button" onClick={confirm}
                                    className="flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-bold text-white bg-[#1C1C1E] hover:bg-gray-800">
                                    <Check className="w-3.5 h-3.5" /> 확인
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default TimePickerPopover;
