// 대학별 합격 집계 규칙 (꼼스탯 공용)
//  - 대학별 합격 현황표(UnivPassCountTableWidget)와 공식 인쇄 보고서(PrintReportTab)가 같은 규칙으로 세도록 한 곳에 둠
//  - 주요 대학은 본교만 셈(분교는 권역별로), 의치한약수는 캠퍼스와 관계없이 학과로 셈
import { isMedicalDept } from './medicalDept'

// -------------------------------------------------------------
// 1. 합격 판정 헬퍼 (최초합격, 충원합격, 최종합격, 등록완료 포함)
// -------------------------------------------------------------
export function isPass(app) {
  if (!app) return false
  const final = String(app.finalStage || '').trim()
  const reg = String(app.registerStatus || '').trim()
  if (final.includes('불합')) return false
  return final.includes('합격') || final.includes('충원') || final.includes('최초') || reg === 'Y'
}

export function getStudentKey(app) {
  if (app.studentKey) return app.studentKey
  const c = app.classNum || ''
  const n = app.studentNum || ''
  const name = app.name || ''
  return `${c}-${n}_${name}`
}

// -------------------------------------------------------------
// 2. 의치한약수 계열 판정 헬퍼
// -------------------------------------------------------------
function isMedical(app) {
  return isMedicalDept(app?.dept)
}

// -------------------------------------------------------------
// 3. 주요 대학 목록 정의 (사용자 지정 32개 순서)
// -------------------------------------------------------------
export const MAJOR_TARGETS = [
  {
    id: 'MED',
    name: '의치한약수',
    matcher: (app) => isMedical(app)
  },
  {
    id: 'SNU',
    name: '서울대',
    matcher: (app) => {
      const u = String(app.univName || '')
      if (u.includes('서울대') || u.includes('서울대학교')) {
        return !u.includes('남서울') && !u.includes('동서울') && !u.includes('시립') && !u.includes('과기') && !u.includes('여자') && !u.includes('여대')
      }
      return false
    }
  },
  {
    id: 'YONSEI',
    name: '연세대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('연세대') || u.includes('연세대학교')) && !u.includes('미래')
    }
  },
  {
    id: 'KOREA',
    name: '고려대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('고려대') || u.includes('고려대학교')) && !u.includes('세종')
    }
  },
  {
    id: 'KAIST',
    name: '카이스트',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('KAIST') || u.includes('한국과학기술원') || u.includes('카이스트')
    }
  },
  {
    id: 'POSTECH',
    name: '포스텍',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('POSTECH') || u.includes('포항공과대') || u.includes('포항공대') || u.includes('포스텍')
    }
  },
  {
    id: 'SOGANG',
    name: '서강대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('서강대') || u.includes('서강대학교')
    }
  },
  {
    id: 'SKKU',
    name: '성균관대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('성균관대') || u.includes('성균관대학교')
    }
  },
  {
    id: 'HANYANG',
    name: '한양대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('한양대') || u.includes('한양대학교')) && !u.includes('ERICA') && !u.includes('에리카')
    }
  },
  {
    id: 'EWHA',
    name: '이화여대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('이화여대') || u.includes('이화여자대')
    }
  },
  {
    id: 'TECH_GIST_ETC',
    name: '과기원(카이스트 제외)',
    matcher: (app) => {
      const u = String(app.univName || '')
      return ['GIST', '광주과학기술원', 'UNIST', '울산과학기술원', 'DGIST', '대구경북과학기술원', '한국에너지공과대', 'KENTECH'].some(k => u.includes(k))
    }
  },
  {
    id: 'CHUNGANG',
    name: '중앙대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('중앙대') || u.includes('중앙대학교')
    }
  },
  {
    id: 'KYUNGHEE',
    name: '경희대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('경희대') || u.includes('경희대학교')
    }
  },
  {
    id: 'HUFS',
    name: '한국외대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('한국외국어대') || u.includes('한국외대')
    }
  },
  {
    id: 'UOS',
    name: '서울시립대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('서울시립대') || u.includes('시립대')
    }
  },
  {
    id: 'KONKUK',
    name: '건국대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('건국대') || u.includes('건국대학교')) && !u.includes('글로컬')
    }
  },
  {
    id: 'DONGGUK',
    name: '동국대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('동국대') || u.includes('동국대학교')) && !u.includes('WISE') && !u.includes('와이즈') && !u.includes('경주')
    }
  },
  {
    id: 'HONGIK',
    name: '홍익대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('홍익대') || u.includes('홍익대학교')) && !u.includes('세종')
    }
  },
  {
    id: 'KOOKMIN',
    name: '국민대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('국민대') || u.includes('국민대학교')
    }
  },
  {
    id: 'SOOKMYUNG',
    name: '숙명여대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('숙명여대') || u.includes('숙명여자대')
    }
  },
  {
    id: 'SOONGSIL',
    name: '숭실대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('숭실대') || u.includes('숭실대학교')
    }
  },
  {
    id: 'SEJONG',
    name: '세종대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('세종대') || u.includes('세종대학교')) && !u.includes('고려대') && !u.includes('홍익대')
    }
  },
  {
    id: 'DANKOOK',
    name: '단국대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('단국대') || u.includes('단국대학교')
    }
  },
  {
    id: 'AJOU',
    name: '아주대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('아주대') || u.includes('아주대학교')
    }
  },
  {
    id: 'GACHON',
    name: '가천대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('가천대') || u.includes('가천대학교')
    }
  },
  {
    id: 'INHA',
    name: '인하대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('인하대') || u.includes('인하대학교')
    }
  },
  {
    id: 'HANYANG_ERICA',
    name: '한양대(에리카)',
    matcher: (app) => {
      const u = String(app.univName || '')
      return (u.includes('한양대') || u.includes('한양대학교')) && (u.includes('ERICA') || u.includes('에리카'))
    }
  },
  {
    id: 'KWANGWOON',
    name: '광운대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('광운대') || u.includes('광운대학교')
    }
  },
  {
    id: 'JIGEOGUK',
    name: '지방거점국립대(본교)',
    matcher: (app) => {
      const u = String(app.univName || '')
      const jigeogukMain = [
        '강원대학교(춘천)', '강원대(춘천)',
        '경북대학교(대구)', '경북대(대구)',
        '경상국립대학교(진주)', '경상국립대(진주)', '경상대(진주)',
        '부산대학교(부산)', '부산대(부산)',
        '전남대학교(광주)', '전남대(광주)',
        '전북대학교(전주)', '전북대(전주)',
        '제주대학교(제주)', '제주대(제주)',
        '충남대학교(대전)', '충남대(대전)',
        '충북대학교(청주)', '충북대(청주)'
      ]
      if (jigeogukMain.some(k => u.includes(k))) return true
      const jigeogukNames = ['강원대', '경북대', '경상국립대', '부산대', '전남대', '전북대', '제주대', '충남대', '충북대']
      return jigeogukNames.some(k => u.includes(k)) && !['삼척', '상주', '통영', '도계', '익산', '여수', '밀양'].some(c => u.includes(c))
    }
  },
  {
    id: 'KNUE',
    name: '한국교원대',
    matcher: (app) => {
      const u = String(app.univName || '')
      return u.includes('한국교원대') || u.includes('교원대')
    }
  },
  {
    id: 'GYODAE',
    name: '전국교대',
    matcher: (app) => {
      const u = String(app.univName || '')
      const gyodaeList = [
        '서울교육대', '서울교대', '경인교육대', '경인교대', '공주교육대', '공주교대',
        '광주교육대', '광주교대', '대구교육대', '대구교대', '부산교육대', '부산교대',
        '전주교육대', '전주교대', '진주교육대', '진주교대', '청주교육대', '청주교대', '춘천교육대', '춘천교대'
      ]
      return gyodaeList.some(k => u.includes(k)) || ((u.includes('교육대') || u.includes('교대')) && !u.includes('기술교육') && !u.includes('교원대'))
    }
  },
  {
    id: 'MILITARY_POLICE',
    name: '사관학교+경찰대',
    // 육군·해군·공군·국군간호사관학교 + 경찰대학
    matcher: (app) => {
      const u = String(app.univName || '').replace(/\s+/g, '')
      return u.includes('사관학교') || u.includes('경찰대')
    }
  }
]

// -------------------------------------------------------------
// 4. 그 밖의 대학 권역별 분류 정의 (사용자 지정 권역)
// -------------------------------------------------------------
// 주요 대학은 본교 합격만 셈. 아래 분교 캠퍼스는 주요 대학 칸에서 빼고 '그 밖의 대학(권역별)'로 보냄
//  (한양대 에리카는 자기 칸이 따로 있으므로 그대로, 의치한약수는 캠퍼스와 관계없이 학과로 셈)
const BRANCH_CAMPUSES = [
  { univ: /연세대/, campus: /원주|미래/ },
  { univ: /중앙대/, campus: /안성/ },
  { univ: /한국외국어대|한국외대/, campus: /글로벌/ },
  { univ: /건국대/, campus: /글로컬|충주/ },
  { univ: /동국대/, campus: /경주|WISE|와이즈/ },
  { univ: /홍익대/, campus: /세종/ },
  { univ: /단국대/, campus: /천안/ },
  { univ: /고려대/, campus: /세종/ },
]
function isBranchCampus(app) {
  const u = String(app?.univName || '')
  return BRANCH_CAMPUSES.some((b) => b.univ.test(u) && b.campus.test(u))
}
const KEEP_BRANCH_IDS = new Set(['MED', 'HANYANG_ERICA'])
MAJOR_TARGETS.forEach((t) => {
  if (KEEP_BRANCH_IDS.has(t.id)) return
  const base = t.matcher
  t.matcher = (app) => !isBranchCampus(app) && base(app)
})

export function matchesAnyMajorTarget(app) {
  // 32개 항목(의치한약수 포함) 중 하나에 해당하면 주요 대학으로 분류
  //  → 목록 밖 대학의 의치한약수 합격도 주요 대학 합계에 들어가고, 권역별 합계에서는 빠짐 (중복 없음)
  return MAJOR_TARGETS.some(t => t.matcher(app))
}

export const REGIONAL_TARGETS = [
  {
    id: 'REG_SEOUL',
    name: '서울권 (기타)',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      return String(app.region || '').trim() === '서울'
    }
  },
  {
    id: 'REG_GYEONGGI_INCHEON',
    name: '경기·인천권 (기타)',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      const r = String(app.region || '').trim()
      return r === '경기' || r === '인천'
    }
  },
  {
    id: 'REG_CHUNGCHEONG',
    name: '충청·대전·세종권',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      const r = String(app.region || '').trim()
      return ['충남', '충북', '대전', '세종'].includes(r)
    }
  },
  {
    id: 'REG_YEONGNAM',
    name: '영남권 (부·울·경/대경)',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      const r = String(app.region || '').trim()
      return ['대구', '경북', '부산', '울산', '경남'].includes(r)
    }
  },
  {
    id: 'REG_HONAM_JEJU',
    name: '호남·제주권',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      const r = String(app.region || '').trim()
      return ['광주', '전남', '전북', '제주'].includes(r)
    }
  },
  {
    id: 'REG_GANGWON',
    name: '강원권',
    isRegional: true,
    matcher: (app) => {
      if (matchesAnyMajorTarget(app)) return false
      return String(app.region || '').trim() === '강원'
    }
  }
]
