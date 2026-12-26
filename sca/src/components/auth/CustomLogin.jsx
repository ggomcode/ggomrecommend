import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow } from '../../lib/branding';
import usePortalTitle from '../../lib/usePortalTitle';
import { loginStaff } from '../../lib/staffAuth';
import InlineSignaturePad from '../common/SignaturePad';
import { ParentSignChoice, ParentLinkModal } from '../common/ParentConsentParts';
import { uploadSignature } from '../../lib/parentConsent';
import { getCachedBranding } from '../../lib/branding';
import { useTeacherGroup, isTeacherCode, cleanCodeInput } from '../../lib/teacherGroup';
import PledgeTerms, { PLEDGE_INTRO, PLEDGE_CHECK_LABEL, PRIVACY_CHECK_LABEL } from '../common/PledgeTerms';
import { Layout, User, Lock, Phone, AlertCircle, CheckCircle2, ArrowRight, Loader2, ShieldCheck, ClipboardCheck, GraduationCap, Users as UsersIcon, Briefcase, Eraser, PenTool } from 'lucide-react';

const CustomLogin = ({ onLoginSuccess }) => {
    const portalTitle = usePortalTitle();
    const [role, setRole] = useState('student'); // student, parent, teacher
    const teacherOn = useTeacherGroup();   // 교사 그룹: 학번 t + 내선번호 (학생 로그인 칸으로 들어옴)
    const [step, setStep] = useState('login'); // login, pledge, pending, rejected, challenge, success
    const [formData, setFormData] = useState({ 
        name: '', 
        studentId: '', 
        phone: '',
        password: '', // For teacher/admin
        pledgeAccepted: false,
        privacyAccepted: false
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [rejectionReason, setRejectionReason] = useState('');
    const [applicantData, setApplicantData] = useState(null);

    const studentSigPad = React.useRef(null);
    const parentSigPad = React.useRef(null);
    const [parentMode, setParentMode] = useState('');      // 학부모 서명: now(지금) / link(링크로)
    const [linkModal, setLinkModal] = useState(null);      // 학부모님께 보낼 서명 링크 안내 { link, after }

    const [schoolName, setSchoolName] = useState(() => {
        try {
            const saved = sessionStorage.getItem('schoolInfo');
            return saved ? JSON.parse(saved).name_en : null;
        } catch (e) {
            return null;
        }
    });

    useEffect(() => {
        const fetchSchoolInfo = async () => {
            const { data } = await fetchSchoolInfoRow();
            if (data?.value) {
                setSchoolName(data.value.name_en || '꼼스카');
                sessionStorage.setItem('schoolInfo', JSON.stringify(data.value));
            } else if (!schoolName) {
                setSchoolName('꼼스카');
            }
        };
        fetchSchoolInfo();
    }, []);

    const resetError = () => setError('');
    
    const autoHyphen = (value) => {
        const d = value.replace(/[^0-9]/g, '').slice(0, 11);
        // 내선형(0XX-XXX-XXXX, 10자리이며 01로 시작하지 않음)
        if (d.length === 10 && !d.startsWith('01')) return d.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
        return d
            .replace(/^(\d{0,3})(\d{0,4})(\d{0,4})$/g, "$1-$2-$3")
            .replace(/(-{1,2})$/g, "");
    };
    const teacherUser = teacherOn && isTeacherCode(applicantData?.student_id);

    const handleRoleChange = (newRole) => {
        setRole(newRole);
        setStep('login');
        setFormData({ ...formData, name: '', studentId: '', phone: '', password: '' });
        resetError();
    };

    const handleInitialSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        if (role === 'teacher') {
            await handleTeacherLogin();
        } else {
            await handleStudentParentLogin();
        }
        setLoading(false);
    };

    // 1. Teacher/Admin Login Logic
    const handleTeacherLogin = async () => {
        // ggomsuite 교사/관리자 계정으로 로그인 (lib/staffAuth.js)
        try {
            const staff = await loginStaff(formData.name, formData.password);
            onLoginSuccess(staff);
        } catch (err) {
            setError(err.message || '아이디 또는 비밀번호가 일치하지 않습니다.');
        }
    };

    const handleStudentParentLogin = async () => {
        const inputName = (formData.name || '').normalize('NFC').trim();
        const inputId = (formData.studentId || '').trim();

        // 이름·학번 확인과 상태 판단은 서버에서 (학생 명단은 교사·관리자만 직접 읽을 수 있음)
        const { data, error: e } = await supabase.rpc('web_login', { p_role: role, p_name: inputName, p_code: inputId, p_phone: null });
        if (e) { setError(e.message || '서버 통신 중 오류가 발생했습니다.'); return; }

        setApplicantData({ name: inputName, student_id: inputId, displayName: data?.name || inputName });
        if (data.state === 'pledge') {
            setFormData(prev => ({ ...prev, phone: '', pledgeAccepted: false, privacyAccepted: false }));
            setParentMode('');
            setStep('pledge');
        } else if (data.state === 'pending') {
            setStep('pending');
        } else if (data.state === 'rejected') {
            setRejectionReason(data.reason || '다시 신청하기 전, 담당 선생님을 찾아오세요.');
            setStep('rejected');
        } else {
            setFormData(prev => ({ ...prev, phone: '' }));
            setStep('challenge');
        }
    };

    // 3. Pledge Submission Logic (학생 서명 필수, 학부모 서명은 지금 받거나 링크로)
    const handlePledgeSubmit = async (e) => {
        e.preventDefault();
        if (!formData.pledgeAccepted || !formData.privacyAccepted) {
            setError('모든 필수 약관에 동의해 주세요.');
            return;
        }
        if (formData.phone.replace(/\D/g, '').length < (teacherUser ? 9 : 10)) {
            setError('올바른 전화번호를 입력해 주세요.');
            return;
        }
        if (!studentSigPad.current || studentSigPad.current.isEmpty()) {
            setError('학생 서명을 해 주세요.');
            return;
        }
        if (!teacherUser && !parentMode) {
            setError('학부모 서명 방법을 골라 주세요.');
            return;
        }
        if (!teacherUser && parentMode === 'now' && (!parentSigPad.current || parentSigPad.current.isEmpty())) {
            setError('학부모님 서명을 받아 주세요.');
            return;
        }

        setLoading(true);
        setError('');

        try {
            const code = applicantData.student_id;
            const studentSignatureUrl = await uploadSignature(studentSigPad.current.getCanvas(), 'sca-student-signatures', code);
            const parentSignatureUrl = !teacherUser && parentMode === 'now'
                ? await uploadSignature(parentSigPad.current.getCanvas(), 'sca-parent-signatures', code)
                : null;

            // 휴대폰 번호 대조(포털)·저장은 서버에서
            const { data, error: e2 } = await supabase.rpc('web_pledge', {
                p_name: applicantData.name, p_code: code, p_phone: formData.phone,
                p_student_sig: studentSignatureUrl, p_parent_sig: parentSignatureUrl,
            });
            if (e2) throw e2;

            const user = data.state === 'ok' ? { ...data.user, role: 'student' } : null;
            if (data.parent_link) {
                // 학부모님께 보낼 서명 링크 안내 → 닫으면 로그인(또는 승인 대기)
                setLinkModal({ link: data.parent_link, after: user ? { user } : { step: 'pending' } });
            } else if (user) {
                onLoginSuccess(user);
            } else {
                setStep('pending');
            }
        } catch (err) {
            setError('신청 처리 중 오류가 발생했습니다: ' + (err.message || '알 수 없는 오류'));
        } finally {
            setLoading(false);
        }
    };

    // 4. Phone Challenge Verification (서버에서 확인)
    const handleChallengeVerify = async (e) => {
        e.preventDefault();
        setLoading(true);
        const { data, error: e2 } = await supabase.rpc('web_login', {
            p_role: role, p_name: applicantData?.name || formData.name, p_code: applicantData?.student_id || formData.studentId, p_phone: formData.phone,
        });
        setLoading(false);
        if (e2) { setError(e2.message || '입력하신 전화번호가 등록된 정보와 일치하지 않습니다.'); return; }
        if (data?.state === 'ok' && data.user) {
            onLoginSuccess({ ...data.user, role });
        } else {
            setError('로그인하지 못했습니다. 처음부터 다시 시도해 주세요.');
        }
    };

    return (
        <div className="min-h-dvh bg-ios-gray-6 flex items-center justify-center p-6 font-sans">
            {linkModal && (
                <ParentLinkModal link={linkModal.link} kind="first" schoolName={getCachedBranding().schoolName} cafeName={schoolName}
                    onClose={() => {
                        const after = linkModal.after;
                        setLinkModal(null);
                        if (after?.user) onLoginSuccess(after.user);
                        else setStep('pending');
                    }} />
            )}
            <div className="w-full max-w-md bg-white rounded-4xl shadow-2xl shadow-ios-indigo/10 overflow-hidden animate-spring-up border border-gray-100">
                {/* Visual Header */}
                <div className="bg-white p-10 text-ios-ink relative overflow-hidden border-b border-gray-100">
                    <div className="relative z-10 space-y-2">
                        <div className="w-14 h-14 rounded-2xl bg-gray-50 flex items-center justify-center mb-6 border border-gray-100 shadow-xs overflow-hidden">
                            <Layout className="w-7 h-7 text-ios-indigo" />
                        </div>
                        <h1 className={`text-3xl font-black tracking-tighter leading-none transition-opacity duration-300 ${schoolName ? 'opacity-100' : 'opacity-0'}`}>
                            {schoolName || '꼼스카'}
                        </h1>
                        <p className="text-10 font-black tracking-em-30 uppercase text-ios-indigo">Study Cafe System</p>
                    </div>
                    <div className="absolute -right-10 -top-10 w-40 h-40 bg-ios-indigo/5 rounded-full blur-3xl" />
                </div>

                <div className="p-8 space-y-8">
                    {/* Role Selection Tabs */}
                    {step === 'login' && (
                        <div className="flex bg-gray-50 p-1.5 rounded-2xl gap-1">
                            {[
                                { id: 'student', label: '학생', icon: GraduationCap },
                                { id: 'parent', label: '학부모', icon: UsersIcon },
                                { id: 'teacher', label: '교사', icon: Briefcase },
                            ].map((r) => (
                                <button
                                    key={r.id}
                                    onClick={() => handleRoleChange(r.id)}
                                    className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black transition-all ${
                                        role === r.id 
                                            ? 'bg-white text-ios-indigo shadow-md' 
                                            : 'text-ios-gray hover:text-ios-ink'
                                    }`}
                                >
                                    <r.icon className={`w-3.5 h-3.5 ${role === r.id ? 'text-ios-indigo' : 'text-ios-gray'}`} />
                                    {r.label}
                                </button>
                            ))}
                        </div>
                    )}

                    {step === 'login' && (
                        <form onSubmit={handleInitialSubmit} className="space-y-6">
                            <div className="space-y-4">
                                <div className="relative group">
                                    <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-ios-gray group-focus-within:text-ios-indigo transition-colors" />
                                    <input 
                                        required
                                        type="text" 
                                        placeholder={role === 'teacher' ? "아이디 (공용: teacher)" : "이름 (ID)"}
                                        value={formData.name}
                                        onChange={(e) => setFormData({...formData, name: e.target.value})}
                                        autoComplete="off"
                                        autoCorrect="off"
                                        autoCapitalize="none"
                                        spellCheck="false"
                                        className="w-full bg-gray-50 border border-transparent focus:border-ios-indigo focus:bg-white rounded-2xl pl-12 pr-6 py-4 text-sm font-bold transition-all outline-hidden caret-ios-indigo"
                                    />
                                </div>
                                <div className="relative group">
                                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-ios-gray group-focus-within:text-ios-indigo transition-colors" />
                                    <input 
                                        required
                                        type={role === 'teacher' ? "password" : "text"}
                                        inputMode={role === 'teacher' || teacherOn ? "text" : "numeric"}
                                        pattern={role === 'teacher' || teacherOn ? undefined : "[0-9]*"}
                                        placeholder={role === 'teacher' ? "비밀번호 (PW)" : "학번 5자리 (PW)"}
                                        maxLength={role === 'teacher' ? undefined : teacherOn ? 7 : 5}
                                        value={role === 'teacher' ? formData.password : formData.studentId}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (role === 'teacher') {
                                                setFormData({...formData, password: val});
                                            } else {
                                                // Force numeric and remove spaces for Student ID
                                                setFormData({...formData, studentId: teacherOn && role === 'student' ? cleanCodeInput(val, true) : val.replace(/[^0-9]/g, '')});
                                            }
                                        }}
                                        autoComplete="off"
                                        autoCorrect="off"
                                        autoCapitalize="none"
                                        spellCheck="false"
                                        className="w-full bg-gray-50 border border-transparent focus:border-ios-indigo focus:bg-white rounded-2xl pl-12 pr-6 py-4 text-sm font-bold transition-all outline-hidden caret-ios-indigo"
                                    />
                                </div>
                                {role === 'teacher' && (
                                    <p className="text-11 font-bold text-ios-gray leading-relaxed px-1">
                                        선생님은 <b className="text-ios-ink">공용 교사 계정(teacher)</b>으로 로그인하세요. 본인 {portalTitle} 아이디를 기억하시면 그 아이디로 로그인해도 됩니다.
                                    </p>
                                )}
                            </div>

                            {error && (
                                <div className="flex items-center gap-2 text-ios-rose bg-ios-rose/5 p-4 rounded-xl animate-shake">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <p className="text-11 font-black">{error}</p>
                                </div>
                            )}

                            <button 
                                type="submit"
                                disabled={loading}
                                className="w-full py-4 bg-white text-ios-ink border border-gray-100 rounded-2xl font-black text-sm flex items-center justify-center gap-2 hover:scale-102 active:scale-98 transition-all shadow-xl shadow-gray-200/50 ios-tap disabled:opacity-50"
                            >
                                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>로그인 <ArrowRight className="w-4 h-4" /></>}
                            </button>
                        </form>
                    )}

                    {step === 'pledge' && (
                        <form onSubmit={handlePledgeSubmit} className="space-y-6 animate-spring-up">
                            <div className="space-y-2">
                                <h2 className="text-xl font-black text-ios-ink tracking-tight text-center">스터디카페 사용 신청</h2>
                                <p className="text-11 text-ios-gray text-center font-bold">{PLEDGE_INTRO}</p>
                            </div>

                            <PledgeTerms placeName={schoolName} />

                            <div className="space-y-3">
                                <div className="relative group">
                                    <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-ios-gray group-focus-within:text-ios-indigo transition-colors" />
                                    <input 
                                        required
                                        type="tel" 
                                        autoComplete="off"
                                        placeholder="본인 휴대폰 번호 (자동 하이픈)"
                                        value={formData.phone}
                                        onChange={(e) => setFormData({...formData, phone: autoHyphen(e.target.value)})}
                                        className="w-full bg-gray-50 border border-transparent focus:border-ios-indigo focus:bg-white rounded-2xl pl-12 pr-6 py-4 text-sm font-bold transition-all outline-hidden caret-ios-indigo"
                                    />
                                </div>

                                <label className="flex items-start gap-3 p-4 bg-gray-50 rounded-xl cursor-pointer hover:bg-gray-100 transition-all border border-transparent hover:border-gray-200">
                                    <input 
                                        type="checkbox" 
                                        checked={formData.pledgeAccepted}
                                        onChange={(e) => setFormData({...formData, pledgeAccepted: e.target.checked})}
                                        className="mt-0.5"
                                    />
                                    <span className="text-11 font-black text-ios-ink">{PLEDGE_CHECK_LABEL}</span>
                                </label>
                                <label className="flex items-start gap-3 p-4 bg-gray-50 rounded-xl cursor-pointer hover:bg-gray-100 transition-all border border-transparent hover:border-gray-200">
                                    <input 
                                        type="checkbox" 
                                        checked={formData.privacyAccepted}
                                        onChange={(e) => setFormData({...formData, privacyAccepted: e.target.checked})}
                                        className="mt-0.5"
                                    />
                                    <span className="text-11 font-black text-ios-ink">{PRIVACY_CHECK_LABEL}</span>
                                </label>

                                {/* Signature Pads */}
                                <div className="space-y-4 pt-4 border-t border-gray-100">
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-11 font-black text-ios-ink">학생 서명</span>
                                            <button 
                                                type="button" 
                                                onClick={() => studentSigPad.current?.clear()}
                                                className="text-10 text-ios-gray font-bold flex items-center gap-1 hover:text-ios-rose transition-colors"
                                            >
                                                <Eraser className="w-3 h-3" /> 지우기
                                            </button>
                                        </div>
                                        <div className="bg-gray-50 rounded-2xl border border-gray-100 overflow-hidden h-32 relative">
                                            <InlineSignaturePad 
                                                ref={studentSigPad}
                                                penColor="#1C1C1E"
                                            />
                                        </div>
                                    </div>

                                    {!teacherUser && <ParentSignChoice mode={parentMode} onMode={setParentMode} padRef={parentSigPad} />}
                                </div>
                            </div>

                            {error && (
                                <div className="text-ios-rose text-11 font-black text-center">{error}</div>
                            )}

                            <div className="flex gap-2">
                                <button 
                                    type="button"
                                    onClick={() => setStep('login')}
                                    className="flex-1 py-4 bg-gray-100 text-ios-gray rounded-2xl font-black text-sm ios-tap"
                                >
                                    취소
                                </button>
                                <button 
                                    type="submit"
                                    disabled={loading}
                                    className="flex-2 py-4 bg-white text-ios-ink border border-gray-100 rounded-2xl font-black text-sm shadow-xl shadow-gray-200/50 ios-tap"
                                >
                                    {loading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : '서약 및 신청 완료'}
                                </button>
                            </div>
                        </form>
                    )}

                    {step === 'pending' && (
                        <div className="text-center space-y-6 py-4 animate-spring-up">
                            <div className="w-20 h-20 rounded-4xl bg-ios-amber/10 flex items-center justify-center mx-auto mb-2 border border-ios-amber/20 shadow-inner">
                                <Loader2 className="w-10 h-10 text-ios-amber animate-spin" />
                            </div>
                            <div className="space-y-2">
                                <h2 className="text-xl font-black text-ios-ink tracking-tight">승인 대기 중</h2>
                                <p className="text-xs text-ios-gray font-medium leading-relaxed px-4">
                                    사용 신청이 정상적으로 접수되었습니다. 관리자 승인 완료 후 이용이 가능합니다.
                                </p>
                            </div>
                            <button onClick={() => setStep('login')} className="text-xs font-black text-ios-indigo uppercase tracking-widest">돌아가기</button>
                        </div>
                    )}

                    {step === 'rejected' && (
                        <div className="text-center space-y-6 py-4 animate-spring-up">
                            <div className="w-20 h-20 rounded-4xl bg-ios-rose/10 flex items-center justify-center mx-auto mb-2 border border-ios-rose/20 shadow-inner">
                                <AlertCircle className="w-10 h-10 text-ios-rose" />
                            </div>
                            <div className="space-y-2">
                                <h2 className="text-xl font-black text-ios-ink tracking-tight">신청 거절됨</h2>
                                <div className="bg-ios-rose/5 p-4 rounded-xl mt-4 max-w-70 mx-auto text-left">
                                    <p className="text-9 font-black text-ios-rose/70 uppercase mb-1 tracking-widest">사유</p>
                                    <p className="text-11 font-bold text-ios-rose leading-relaxed">{rejectionReason}</p>
                                </div>
                            </div>
                            <button onClick={() => setStep('login')} className="w-full py-4 bg-white text-ios-ink border border-gray-100 rounded-2xl font-black text-xs shadow-xl shadow-gray-200/50 ios-tap uppercase tracking-widest">다시 신청하기</button>
                        </div>
                    )}

                    {step === 'challenge' && (
                        <form onSubmit={handleChallengeVerify} className="space-y-6 animate-spring-up">
                            <div className="text-center space-y-4">
                                <div className="w-20 h-20 rounded-4xl bg-ios-emerald/10 flex items-center justify-center mx-auto border border-ios-emerald/20 shadow-inner">
                                    <ShieldCheck className="w-10 h-10 text-ios-emerald" />
                                </div>
                                <div className="space-y-2">
                                    <h2 className="text-xl font-black text-ios-ink tracking-tight">
                                        {role === 'parent' ? '학생 확인' : '본인 확인'}
                                    </h2>
                                    <p className="text-11 text-ios-gray font-bold">
                                        {role === 'parent' ? '자녀의 전화번호를 입력해 주세요.' : '등록된 전화번호를 입력해 주세요.'}
                                    </p>
                                </div>
                            </div>

                            <div className="relative group">
                                <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-ios-gray group-focus-within:text-ios-indigo transition-colors" />
                                <input 
                                    required
                                    type="tel" 
                                    placeholder={role === 'parent' ? "자녀의 휴대폰 번호" : "등록된 휴대폰 번호"}
                                    value={formData.phone}
                                    onChange={(e) => setFormData({...formData, phone: autoHyphen(e.target.value)})}
                                    className="w-full bg-gray-50 border border-transparent focus:border-ios-indigo focus:bg-white rounded-2xl pl-12 pr-6 py-4 text-sm font-bold transition-all outline-hidden caret-ios-indigo"
                                />
                            </div>

                            {error && (
                                <div className="text-ios-rose text-11 font-black text-center animate-shake">{error}</div>
                            )}

                            <button 
                                type="submit"
                                className="w-full py-4 bg-white text-ios-ink border border-gray-100 rounded-2xl font-black text-sm shadow-xl shadow-gray-200/50 ios-tap"
                            >
                                {role === 'parent' ? '자녀 확인 완료' : '본인 확인 완료'}
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};

export default CustomLogin;
