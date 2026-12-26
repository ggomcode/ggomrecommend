import { useState, useEffect, useRef } from 'react'
import { Layout, Calendar, User, Settings, LogOut, Search, MapPin, ShieldCheck, Map, Users, RefreshCw, Printer, Box, QrCode, Unplug, CalendarDays, Clock, BarChart3, ChevronDown, Archive, ClipboardList } from 'lucide-react'
import FloorPlanEditor from './components/admin/FloorPlanEditor'
import LivePresence from './components/admin/LivePresence'
import KioskDeviceManager from './components/admin/KioskDeviceManager'
import AttendanceStats from './components/admin/AttendanceStats'
import DutyTeachers from './components/admin/DutyTeachers'
import DutyAssign from './components/admin/DutyAssign'
import DutyRegister from './components/admin/DutyRegister'
import DutyBoard from './components/admin/DutyBoard'
import TeacherMobileView from './components/teacher/TeacherMobileView'
import StudentPortal from './components/student/StudentPortal'
import StudentManagement from './components/admin/StudentManagement'
import CustomLogin from './components/auth/CustomLogin'
import SystemSettings from './components/admin/SystemSettings'
import AttendancePrint from './components/admin/AttendancePrint'
import ZoneManagement from './components/admin/ZoneManagement'
import ZoneGradeManager from './components/admin/ZoneGradeManager'
import DaySurveyManager from './components/admin/DaySurveyManager'
import { supabase } from './lib/supabase'
import { fetchSchoolInfoRow, getCachedSchoolInfo, getCachedPortalTitle } from './lib/branding';
import usePortalTitle from './lib/usePortalTitle';
import { resolveStaffFromSession, logoutStaff } from './lib/staffAuth';
import { format, parseISO } from 'date-fns'
import { getKioskCredentials, getKioskPath, unregisterThisKiosk } from './kiosk/kioskDevice'

const KIOSK_IDLE_RETURN_MS = 5 * 60 * 1000


function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const savedTab = sessionStorage.getItem('activeTab');
    if (savedTab && savedTab !== 'map') return savedTab;   // 예약 탭은 없어짐 (QR 입·퇴실로 대체)
    
    // Check initial user from sessionStorage to decide default landing page
    const savedUserStr = sessionStorage.getItem('currentUser');
    if (savedUserStr) {
      try {
        const user = JSON.parse(savedUserStr);
        if (['admin', 'teacher'].includes(user.role)) return 'admin';
      } catch (e) {
        console.error('Failed to parse saved user', e);
      }
    }
    return 'admin';
  })
  const [adminSubTab, setAdminSubTab] = useState(() => {
    const saved = sessionStorage.getItem('adminSubTab');
    if (saved === 'sessions') return 'schedule';   // '세션 관리'는 '학습 일정·세션 관리'로 합쳐짐
    return saved || 'attendance';
  })
  // 운영 캘린더에서 누른 날짜 → 학습 일정·세션 관리의 날짜별 예외 등록에 넣음 (메뉴로 직접 들어가면 비움)
  const [pickedScheduleDate, setPickedScheduleDate] = useState(null)
  // 왼쪽 메뉴 묶음 펼침 상태 (모두 접고 펼 수 있음, 메뉴로 이동하면 그 묶음은 자동으로 펼침)
  //  null = 아직 아무것도 안 누름 → 지금 보고 있는 메뉴의 묶음만 펼침
  const [openMenuGroups, setOpenMenuGroups] = useState(() => {
    try { const v = JSON.parse(sessionStorage.getItem('scaOpenMenuGroups') || 'null'); return Array.isArray(v) ? v : null } catch (e) { return null }
  })
  useEffect(() => { if (openMenuGroups) sessionStorage.setItem('scaOpenMenuGroups', JSON.stringify(openMenuGroups)) }, [openMenuGroups])
  const toggleMenuGroup = (name, activeGroup) => setOpenMenuGroups((prev) => {
    const base = prev ?? (activeGroup ? [activeGroup] : [])
    return base.includes(name) ? base.filter((g) => g !== name) : [...base, name]
  })
  const openMenuGroup = (name) => setOpenMenuGroups((prev) => (prev && !prev.includes(name) ? [...prev, name] : prev))
  const [selectedSeat, setSelectedSeat] = useState(null)
  const [currentUser, setCurrentUser] = useState(() => {
    const savedUser = sessionStorage.getItem('currentUser');
    return savedUser ? JSON.parse(savedUser) : null;
  })
  const [viewDate, setViewDate] = useState(format(new Date(), 'yyyy-MM-dd')); // Global date state for seat map
  const [selectedZoneId, setSelectedZoneId] = useState(null); // Global state for current zone
  const [schoolInfo, setSchoolInfo] = useState(() => {
    const saved = sessionStorage.getItem('schoolInfo');
    return saved ? JSON.parse(saved) : getCachedSchoolInfo();
  });
  
  // Proxy Search State (Global)
  // 상단 '포털로 돌아가기' 버튼 이름: ggomsuite 환경설정의 시스템 이름 (예: 3학년 포털)
  const portalTitle = usePortalTitle();
  const [proxySearchQuery, setProxySearchQuery] = useState('');
  const [proxySearchResults, setProxySearchResults] = useState([]);
  const [selectedProxyUser, setSelectedProxyUser] = useState(null);
  const [isProxySearching, setIsProxySearching] = useState(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState(() => {
    return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
  });
  const [isSeatModalOpen, setIsSeatModalOpen] = useState(false);
  const [isManualSeatModalOpen, setIsManualSeatModalOpen] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setIsMobilePortrait(window.innerWidth < 768 && window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Handle Search
  const handleProxySearch = async (queryInput) => {
    const query = queryInput.trim();
    if (!query) return;

    setIsProxySearching(true);
    let combinedResults = [];
    
    try {
      // User confirmed 'profiles_student' is the correct table
      const { data, error } = await supabase
        .from('profiles_student')
        .select('*')
        .or(`full_name.ilike.%${query}%,username.ilike.%${query}%`)
        .limit(50);

      if (error) {
         console.error('[Search Error]', error);
      } else if (data) {
         // Map results to the expected format
         combinedResults = data.map(item => ({
            id: item.id,
            full_name: item.full_name,
            username: item.username,
            grade: item.grade || 0,
            class_number: item.class_number || 0,
            student_number: item.student_number || 0,
            role: 'student'
         }));
      }

      setProxySearchResults(combinedResults);
    } catch (err) {
      console.error('Search Error:', err);
      setProxySearchResults([]);
    } finally {
      setIsProxySearching(false);
    }
  };

  useEffect(() => {
    const fetchSchoolInfo = async () => {
      const { data } = await fetchSchoolInfoRow();
      if (data?.value) {
        setSchoolInfo(data.value);
        sessionStorage.setItem('schoolInfo', JSON.stringify(data.value));
      }
    };
    fetchSchoolInfo();
  }, []);

  // Persist session to sessionStorage
  useEffect(() => {
    if (currentUser) {
      sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
    } else {
      sessionStorage.removeItem('currentUser');
    }
  }, [currentUser]);

  useEffect(() => {
    sessionStorage.setItem('activeTab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    sessionStorage.setItem('adminSubTab', adminSubTab);
  }, [adminSubTab]);

  // 지금은 쓰지 않는 localStorage 값 지우기
  useEffect(() => {
    const unusedKeys = ['currentUser', 'activeTab', 'adminSubTab', 'schoolInfo', 'schoolName'];
    unusedKeys.forEach(key => localStorage.removeItem(key));
  }, []);


  const handleZoneChange = (zoneId) => {
    setSelectedZoneId(zoneId);
    setSelectedSeat(null); // Explicitly clear seat on zone change
  };

  // ggomsuite 에 로그인한 교사/관리자는 꼼스카에 자동 로그인 (lib/staffAuth.js)
  const [isCheckingStaffSession, setIsCheckingStaffSession] = useState(() => !sessionStorage.getItem('currentUser'));
  useEffect(() => {
    if (!isCheckingStaffSession) return;
    let cancelled = false;
    resolveStaffFromSession()
      .then((staff) => {
        if (cancelled || !staff) return;
        setCurrentUser(staff);
        setActiveTab('admin');
      })
      .catch((err) => console.warn('[SSO] 자동 로그인 확인 실패:', err))
      .finally(() => { if (!cancelled) setIsCheckingStaffSession(false); });
    return () => { cancelled = true; };
  }, [isCheckingStaffSession]);

  // 교사/관리자로 기억된 상태라도 실제 로그인(서버 권한)이 살아 있는지 확인
  //  · ggomsuite 에서 로그아웃·로그인 만료·다른 계정 로그인 → 화면은 '관리자'인데 서버는 거절하는 문제 방지
  //  · 화면을 열 때 한 번 + 로그인 상태가 바뀔 때마다 확인, 권한이 없으면 로그인 화면으로
  const leavingRef = useRef(false);   // 직접 로그아웃·키오스크 복귀 중에는 안내하지 않음
  const isStaffUser = ['admin', 'teacher'].includes(currentUser?.role);
  useEffect(() => {
    if (!isStaffUser) return undefined;
    leavingRef.current = false;   // 다시 로그인함
    let cancelled = false;
    const verify = async (reason) => {
      const { data: { session } } = await supabase.auth.getSession();
      const { data: ok } = session ? await supabase.rpc('is_staff') : { data: false };
      if (cancelled || ok || leavingRef.current) return;
      setCurrentUser(null);
      sessionStorage.removeItem('currentUser');
      alert(reason || (session
        ? `이 계정은 교사/관리자 권한이 확인되지 않습니다. (${getCachedPortalTitle()} 계정의 권한을 확인하세요)\n다시 로그인해 주세요.`
        : '로그인이 끝났습니다. 다시 로그인해 주세요.'));
    };
    verify();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') verify('로그아웃되었습니다. 다시 로그인해 주세요.');
      else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') verify();
    });
    return () => { cancelled = true; sub?.subscription?.unsubscribe(); };
  }, [isStaffUser]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogout = async () => {
    leavingRef.current = true;
    if (['admin', 'teacher'].includes(currentUser?.role)) {
      await logoutStaff();
    }
    setCurrentUser(null);
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('activeTab');
    sessionStorage.removeItem('adminSubTab');
    setActiveTab('admin');
  };

  // 이 기기가 키오스크 태블릿이면: 관리 화면을 쓰다가 나갈 때 로그아웃 후 QR 화면으로 복귀
  const isKioskDevice = Boolean(getKioskCredentials());
  const returnToKiosk = async () => {
    leavingRef.current = true;
    await logoutStaff();
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('activeTab');
    sessionStorage.removeItem('adminSubTab');
    // replace: 방문 기록에서 관리 화면을 지움 → 키오스크에서 뒤로가기로 (로그아웃된) 관리 화면에 돌아오지 않음
    window.location.replace(getKioskPath());
  };

  // 뒤로가기로 브라우저가 저장해 둔 화면(bfcache)을 다시 보여 줄 때: 그 사이 로그아웃됐으면 새로 불러옴
  //  (저장된 화면은 '관리자'로 보이지만 실제 로그인은 끝나 있어 자료가 0건으로 보이는 문제 방지)
  useEffect(() => {
    const onShow = (e) => {
      if (!e.persisted) return;
      const saved = sessionStorage.getItem('currentUser');
      if (!saved) { window.location.reload(); return; }
      let role = '';
      try { role = JSON.parse(saved)?.role || ''; } catch (err) { /* ignore */ }
      if (!['admin', 'teacher'].includes(role)) return;   // 학생·학부모는 로그인 세션을 쓰지 않음
      supabase.auth.getSession().then(({ data: { session } }) => { if (!session) window.location.reload(); });
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  // 이 기기의 키오스크 등록 해제 (관리자만) → 일반 관리 화면으로 계속 사용
  const unregisterKioskDevice = async () => {
    if (!confirm('이 기기의 키오스크 등록을 해제할까요?\n해제하면 이 기기의 QR 은 더 이상 사용할 수 없고, 5분 자동 복귀도 꺼집니다.')) return;
    await unregisterThisKiosk(supabase);
    alert('키오스크 등록이 해제되었습니다.');
    window.location.reload();
  };

  // 키오스크 태블릿에서 관리 화면을 5분간 조작하지 않으면 자동으로 QR 화면 복귀 (로그인 방치 방지)
  useEffect(() => {
    if (!isKioskDevice || !currentUser) return undefined;
    let timer = null;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(returnToKiosk, KIOSK_IDLE_RETURN_MS);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isKioskDevice, currentUser]);

  if (!currentUser && isCheckingStaffSession) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-ios-gray-6">
        <div className="w-10 h-10 border-4 border-ios-indigo/20 border-t-ios-indigo rounded-full animate-spin" />
      </div>
    );
  }

  if (!currentUser) {
    return <CustomLogin onLoginSuccess={(user) => {
      setCurrentUser(user);
      // Automatically switch to Admin tab for staff on login
      if (['admin', 'teacher'].includes(user.role)) {
        setActiveTab('admin');
      }
    }} />
  }

  // Define Menu Items by Role
  // Define Menu Items by Role - Swapped 'admin' and 'map' order
  const mainNavItems = [
    { id: 'admin', icon: Settings, label: '관리자/교사용 도구', roles: ['admin', 'teacher'] },
    { id: 'attendance', icon: MapPin, label: '출석 인증', roles: ['student'] },
    { id: 'profile', icon: User, label: '나의 학습 현황', roles: ['student', 'parent'] },
  ].filter(item => !item.roles || item.roles.includes(currentUser.role));

  const staffMenuGroups = [
    {
      group: '현장 모니터링',
      items: [
        { id: 'attendance', label: '실시간 출석 현황', icon: Search, roles: ['admin', 'teacher'] },
        { id: 'attendance_print', label: '출석부 출력', icon: Printer, roles: ['admin', 'teacher'] },
      ]
    },
    {
      group: '통계',
      items: [
        { id: 'stats', label: '출결 통계', icon: BarChart3, roles: ['admin'] },
        { id: 'finalize', label: '출결 확정 기록', icon: Archive, roles: ['admin'] },
      ]
    },
    {
      group: '학습 공간',
      items: [
        { id: 'zones', label: '학습 공간 리스트', icon: Box, roles: ['admin'] },
        { id: 'layout', label: '공간 배치 편집', icon: Map, roles: ['admin'] },
        { id: 'zone_grades', label: '구역별 학년 지정', icon: ShieldCheck, roles: ['admin'] },
      ]
    },
    {
      group: '학습 일정',
      items: [
        { id: 'calendar', label: '운영 캘린더', icon: CalendarDays, roles: ['admin'] },
        { id: 'schedule', label: '학습 일정·세션 관리', icon: Clock, roles: ['admin'] },
        { id: 'day_survey', label: '특정일 참가 사전조사', icon: ClipboardList, roles: ['admin', 'teacher'] },
      ]
    },
    {
      group: '감독 관리',
      items: [
        { id: 'safety', label: '감독표', icon: ShieldCheck, roles: ['admin', 'teacher'] },
        { id: 'duty_teachers', label: '감독 배정 후보', icon: Users, roles: ['admin'] },
        { id: 'duty_assign', label: '감독 배정', icon: CalendarDays, roles: ['admin'] },
        { id: 'duty_register', label: '감독 서명부', icon: Printer, roles: ['admin', 'teacher'] },
      ]
    },
    {
      group: '시스템 설정',
      items: [
        { id: 'students', label: '학생 명단 관리', icon: Users, roles: ['admin'] },
        { id: 'kiosks', label: '키오스크·휴대폰 관리', icon: QrCode, roles: ['admin'] },
        { id: 'settings', label: '환경 설정', icon: Settings, roles: ['admin'] },
      ]
    }
  ].map(group => ({
    ...group,
    items: group.items.filter(item => item.roles.includes(currentUser.role))
  })).filter(group => group.items.length > 0);

  const isStaff = ['admin', 'teacher'].includes(currentUser.role);
  const shouldShowMobileView = currentUser.role === 'teacher' || (currentUser.role === 'admin' && isMobilePortrait);

  if (shouldShowMobileView) {
    return <TeacherMobileView onLogout={handleLogout} currentUser={currentUser} />;
  }

  if (currentUser.role === 'student') {
    return <StudentPortal onLogout={handleLogout} currentUser={currentUser} />;
  }

  if (currentUser.role === 'parent') {
    return <StudentPortal parent onLogout={handleLogout} currentUser={currentUser} />;
  }

  return (
    <div className="flex flex-col h-dvh bg-ios-gray-6 text-ios-ink overflow-hidden font-sans selection:bg-ios-indigo/10">
      {/* Top Header - Unified Glass Material */}
      <header className="glass-header px-4 py-2.5 lg:px-8 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-6">
          {/* Logo - Refined Branding */}
          <div className="flex items-center gap-3 group cursor-default">
            <div className="w-9 h-9 rounded-apple-md bg-ios-ink flex items-center justify-center shadow-lg shadow-black/5 group-hover:scale-105 transition-transform">
              <Layout className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-tighter leading-none text-ios-ink">{schoolInfo.name_en || '꼼스카'}</h1>
              <p className="text-9 font-black text-ios-indigo tracking-widest uppercase opacity-60 mt-1">Study Cafe</p>
            </div>
          </div>

          {/* Navigation Tabs - Glass Control Group */}
          <nav className="flex items-center gap-1 bg-gray-200/20 backdrop-blur-2xl p-1 rounded-apple-md border border-white/40 ml-4">
            {mainNavItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2 px-5 py-2 rounded-apple-md transition-all duration-300 ios-tap group relative ${
                  activeTab === item.id 
                    ? 'bg-white shadow-xs text-ios-ink' 
                    : 'text-ios-ink/50 hover:text-ios-ink hover:bg-white/40'
                }`}
              >
                <item.icon className={`w-4 h-4 transition-all duration-300 ${activeTab === item.id ? 'text-ios-indigo' : 'group-hover:scale-110'}`} />
                <span className="font-black text-13">{item.label}</span>
              </button>
            ))}
          </nav>

        </div>

         <div className="flex items-center gap-7">
          <div className="flex items-center gap-3 bg-gray-200/20 p-1 px-4 py-2 rounded-apple-md border border-white/40 backdrop-blur-lg">
            <div className="w-8 h-8 rounded-full overflow-hidden bg-white/50 border border-white flex items-center justify-center shadow-xs">
              <User className="w-4 h-4 text-ios-indigo" />
            </div>
            <div className="text-left">
              <p className="text-13 font-black leading-none text-ios-ink uppercase">{currentUser?.full_name}</p>
              <p className="text-9 font-black text-ios-indigo tracking-widest mt-1 uppercase opacity-60 italic">{currentUser?.role}</p>
            </div>
          </div>
          
          {['admin', 'teacher'].includes(currentUser?.role) && (
            <a
              href={`${import.meta.env.BASE_URL}select-system`}
              className="flex items-center gap-2 p-2 px-5 rounded-apple-md text-ios-gray hover:text-ios-indigo hover:bg-ios-indigo/5 transition-all ios-tap border border-transparent hover:border-ios-indigo/10"
              title={`${portalTitle}(으)로 돌아가기`}
            >
              <Layout className="w-4 h-4 shrink-0" />
              <span className="font-bold text-13 whitespace-nowrap max-w-56 truncate">{portalTitle}</span>
            </a>
          )}

          {['admin', 'teacher'].includes(currentUser?.role) && (
            isKioskDevice ? (
              <button
                onClick={returnToKiosk}
                className="flex items-center gap-2 p-2 px-5 rounded-apple-md text-ios-amber bg-ios-amber/10 hover:bg-ios-amber/20 transition-all ios-tap border border-ios-amber/20"
                title="로그아웃하고 이 태블릿의 QR 화면으로 돌아갑니다 (5분간 조작이 없으면 자동 복귀)"
              >
                <QrCode className="w-4 h-4" />
                <span className="font-bold text-13">키오스크로 돌아가기</span>
              </button>
            ) : (
              <a
                href={getKioskPath()}
                className="flex items-center gap-2 p-2 px-5 rounded-apple-md text-ios-gray hover:text-ios-amber hover:bg-ios-amber/5 transition-all ios-tap border border-transparent hover:border-ios-amber/10"
                title="이 기기를 입·퇴실 QR 키오스크 화면으로 엽니다 (처음이면 등록 화면)"
              >
                <QrCode className="w-4 h-4" />
                <span className="font-bold text-13">키오스크</span>
              </a>
            )
          )}

          {isKioskDevice && currentUser?.role === 'admin' && (
            <button
              onClick={unregisterKioskDevice}
              className="flex items-center gap-2 p-2 px-4 rounded-apple-md text-ios-gray hover:text-ios-rose hover:bg-ios-rose/5 transition-all ios-tap border border-transparent hover:border-ios-rose/10"
              title="이 기기를 키오스크에서 해제합니다 (서버에서도 사용 중지)"
            >
              <Unplug className="w-4 h-4" />
              <span className="font-bold text-13">키오스크 등록 해제</span>
            </button>
          )}

          <button
            onClick={handleLogout}
            className="flex items-center gap-2 p-2 px-5 rounded-apple-md text-ios-gray hover:text-ios-rose hover:bg-ios-rose/5 transition-all ios-tap border border-transparent hover:border-ios-rose/10 group"
          >
            <LogOut className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
            <span className="font-bold text-13">로그아웃</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 h-full flex overflow-hidden relative">
        {activeTab === 'admin' ? (
          <div className="flex-1 flex overflow-hidden w-full">
             {/* Staff Sidebar - Slim Glass Sidebar */}
            <aside className="w-64 glass-material flex flex-col p-6 shrink-0 z-30 shadow-[4px_0_40px_rgba(0,0,0,0.02)] translate-x-0 min-h-0 overflow-y-auto">
              <div className="flex-1 space-y-3">
                {staffMenuGroups.map((group, gIdx) => {
                  const hasActive = group.items.some((item) => item.id === adminSubTab)
                  const activeGroup = staffMenuGroups.find((g) => g.items.some((item) => item.id === adminSubTab))?.group
                  const open = openMenuGroups === null ? hasActive : openMenuGroups.includes(group.group)
                  return (
                  <div key={gIdx} className="space-y-1.5">
                    <button
                      onClick={() => toggleMenuGroup(group.group, activeGroup)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-apple-md hover:bg-white/40 transition-colors ${hasActive ? 'text-ios-indigo' : 'text-ios-gray/70'}`}
                      title={open ? '접기' : '펼치기'}
                    >
                      <span className="text-11 font-black uppercase tracking-em-25">{group.group}</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
                    </button>
                    {open && (
                    <div className="space-y-1.5">
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => { setAdminSubTab(item.id); setPickedScheduleDate(null); openMenuGroup(group.group) }}
                          className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-apple-md text-13.5 font-bold transition-all ios-tap group ${
                            adminSubTab === item.id 
                              ? 'bg-white shadow-xs text-ios-ink' 
                              : 'text-ios-gray hover:text-ios-ink hover:bg-white/40'
                          }`}
                        >
                          <item.icon className={`w-4 h-4 ${adminSubTab === item.id ? 'text-ios-indigo' : 'text-ios-gray/50 group-hover:text-ios-indigo transition-colors'}`} />
                          {item.label}
                        </button>
                      ))}
                    </div>
                    )}
                  </div>
                  )
                })}
              </div>
              
              {/* Bottom Version Info */}
              <div className="pt-6 border-t border-gray-50">
                <p className="text-8 font-bold text-gray-300 tracking-tighter uppercase italic">© 2026 꼼스위트 · ggomcode · CC BY-NC-SA 4.0</p>
              </div>
            </aside>

            {/* Admin Content View */}
            <div className="flex-1 bg-ios-gray-6 p-6 overflow-hidden">
              <div className="h-full w-full rounded-2xl overflow-hidden shadow-xs border border-black/5 bg-white">
                {adminSubTab === 'zones' ? <ZoneManagement key="zones" mode="zones" /> :
                 adminSubTab === 'calendar' ? <ZoneManagement key="calendar" mode="calendar" onPickDate={(date) => { setPickedScheduleDate({ date }); setAdminSubTab('schedule'); }} /> :
                 adminSubTab === 'schedule' ? <ZoneManagement key="schedule" mode="schedule" pickedDate={pickedScheduleDate} /> :
                 adminSubTab === 'finalize' ? <ZoneManagement key="finalize" mode="finalize" /> :
                 adminSubTab === 'zone_grades' ? <ZoneGradeManager /> :
                 adminSubTab === 'layout' ? <FloorPlanEditor /> : 
                 adminSubTab === 'attendance' ? <LivePresence /> : 
                 adminSubTab === 'attendance_print' ? <AttendancePrint /> :
                 adminSubTab === 'students' ? <StudentManagement /> :
                 adminSubTab === 'kiosks' ? <KioskDeviceManager isAdmin={currentUser?.role === 'admin'} /> :
                 adminSubTab === 'stats' ? <AttendanceStats /> :
                 adminSubTab === 'duty_teachers' ? <DutyTeachers /> :
                 adminSubTab === 'duty_assign' ? <DutyAssign /> :
                 adminSubTab === 'duty_register' ? <DutyRegister /> :
                 adminSubTab === 'settings' ? <SystemSettings /> :
                 adminSubTab === 'day_survey' ? <DaySurveyManager /> :
                 <DutyBoard />}
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}

export default App;
