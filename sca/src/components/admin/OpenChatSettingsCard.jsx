import React, { useEffect, useState } from 'react';
import { MessageCircle, Upload, Save, Trash2, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 환경 설정 → 카카오톡 오픈채팅방 안내
//   QR 첫 이용 학생에게 동의 화면 전에 보여 줄 오픈채팅방 링크와 QR 그림
//   저장: configs (key = 'kakao_openchat') = { url, qr_url, qr_path, updated_at }
//   QR 그림: 저장소 sca-public / openchat/qr-<올린 시각>.png  (보기는 누구나, 올리기는 교사·관리자)
//   링크를 비우면 학생 화면에서 오픈채팅방 안내를 건너뜀
// ────────────────────────────────────────────────────────────────
const BUCKET = 'sca-public';
const KEY = 'kakao_openchat';

export default function OpenChatSettingsCard() {
    const [url, setUrl] = useState('');
    const [qrUrl, setQrUrl] = useState('');
    const [qrPath, setQrPath] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);   // { ok, text }

    useEffect(() => {
        supabase.from('configs').select('value').eq('key', KEY).maybeSingle().then(({ data }) => {
            const v = data?.value || {};
            setUrl(v.url || '');
            setQrUrl(v.qr_url || '');
            setQrPath(v.qr_path || '');
            setLoading(false);
        });
    }, []);

    const flash = (ok, text) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 4000); };

    const save = async (next = {}) => {
        const value = {
            url: (next.url ?? url).trim(),
            qr_url: next.qr_url ?? qrUrl,
            qr_path: next.qr_path ?? qrPath,
            updated_at: new Date().toISOString(),
        };
        if (value.url && !/^https?:\/\//.test(value.url)) { flash(false, '링크는 https:// 로 시작해야 합니다. (예: https://open.kakao.com/o/...)'); return false; }
        const { error } = await supabase.from('configs').upsert({ key: KEY, value });
        if (error) { flash(false, '저장하지 못했습니다: ' + error.message); return false; }
        flash(true, '저장했습니다.');
        return true;
    };

    const onUpload = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (!/^image\//.test(file.type)) { flash(false, '그림 파일(png, jpg)만 올릴 수 있습니다.'); return; }
        if (file.size > 3 * 1024 * 1024) { flash(false, '3MB 이하의 그림만 올릴 수 있습니다.'); return; }
        setBusy(true);
        try {
            const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
            const path = `openchat/qr-${Date.now()}.${ext}`;
            const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
            if (error) throw error;
            const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
            const old = qrPath;
            setQrUrl(data.publicUrl);
            setQrPath(path);
            if (await save({ qr_url: data.publicUrl, qr_path: path }) && old) {
                supabase.storage.from(BUCKET).remove([old]).catch(() => {});
            }
        } catch (err) {
            flash(false, 'QR 그림을 올리지 못했습니다: ' + (err.message || '') + ' (SQL 을 실행했는지 확인하세요)');
        } finally {
            setBusy(false);
        }
    };

    const removeQr = async () => {
        if (!qrPath || !confirm('오픈채팅방 QR 그림을 지울까요?')) return;
        setBusy(true);
        const old = qrPath;
        setQrUrl(''); setQrPath('');
        if (await save({ qr_url: '', qr_path: '' })) supabase.storage.from(BUCKET).remove([old]).catch(() => {});
        setBusy(false);
    };

    return (
        <section className="space-y-6 animate-fade-in">
            <div className="flex items-center gap-3 mb-2">
                <MessageCircle className="w-5 h-5 text-ios-amber" />
                <h3 className="text-lg font-black text-ios-ink">카카오톡 오픈채팅방 안내</h3>
            </div>
            <div className="bg-gray-50/50 p-6 rounded-2xl border border-gray-100 space-y-5">
                <p className="text-xs font-bold text-ios-gray leading-relaxed">
                    처음 QR을 찍는 학생에게 <b className="text-ios-ink">이용 서약 동의 화면 전에</b> 오픈채팅방 가입 안내를 보여 줍니다.
                    학생은 반드시 이 링크로 들어가야 하고, "링크로 들어갔습니다"에 체크해야 다음으로 넘어갑니다. (가입 여부는 시스템이 확인할 수 없어 저장하지 않습니다)
                    링크를 비우면 안내를 건너뜁니다.
                </p>
                {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-ios-gray" />
                ) : (
                    <>
                        <div className="space-y-2">
                            <label className="text-xs font-black text-ios-ink">오픈채팅방 링크</label>
                            <div className="flex gap-2">
                                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://open.kakao.com/o/..."
                                    className="flex-1 bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-bold" />
                                <button onClick={() => save()} disabled={busy}
                                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-ios-ink text-white text-xs font-black disabled:opacity-50">
                                    <Save className="w-4 h-4" /> 링크 저장
                                </button>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="text-xs font-black text-ios-ink">오픈채팅방 QR 그림 (선택)</label>
                            <div className="flex items-center gap-4">
                                <div className="w-32 h-32 rounded-xl border border-gray-200 bg-white flex items-center justify-center overflow-hidden">
                                    {qrUrl ? <img src={qrUrl} alt="오픈채팅방 QR" className="w-full h-full object-contain" /> : <span className="text-11 font-bold text-ios-gray">없음</span>}
                                </div>
                                <div className="space-y-2">
                                    <label className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-gray-200 text-xs font-black cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-ios-indigo" />} QR 그림 올리기
                                        <input type="file" accept="image/*" className="hidden" onChange={onUpload} />
                                    </label>
                                    {qrUrl && (
                                        <button onClick={removeQr} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-ios-rose">
                                            <Trash2 className="w-4 h-4" /> 지우기
                                        </button>
                                    )}
                                    <p className="text-11 font-bold text-ios-gray">카카오톡 오픈채팅방 → 공유 → QR 코드를 저장해 올리세요.</p>
                                </div>
                            </div>
                        </div>
                        {msg && (
                            <p className={`flex items-center gap-1.5 text-xs font-black ${msg.ok ? 'text-ios-emerald' : 'text-ios-rose'}`}>
                                {msg.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />} {msg.text}
                            </p>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
