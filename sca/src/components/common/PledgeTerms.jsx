import React from 'react';

// ────────────────────────────────────────────────────────────────
// 스터디카페 이용 서약·개인정보 동의 문구 (학생 로그인 화면과 QR 첫 입실 화면이 함께 씀)
// ────────────────────────────────────────────────────────────────
export const PLEDGE_INTRO = '본인은 자기주도학습에 참여함에 있어 올바른 학습 태도와 공동체 질서를 준수하며, 자기주도적 학습 능력 신장을 도모하고자 다음 사항을 성실히 이행할 것을 서약합니다.';

export const PLEDGE_CHECK_LABEL = '행동 지침 및 기타 서약 사항을 확인했습니다. (필수)';
export const PRIVACY_CHECK_LABEL = '개인정보 수집 및 활용에 동의합니다. (필수)';

export default function PledgeTerms({ placeName, className = '' }) {
    return (
        <div className={`bg-gray-50 rounded-2xl p-4 max-h-48 overflow-y-auto space-y-4 text-[11px] font-bold text-ios-gray leading-relaxed border border-gray-100 ${className}`}>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[행동 지침 및 주의 사항]</p>
                <p>1. 학습실 내에서는 항상 정숙을 유지하며, 타인의 학습에 방해가 되는 언행을 하지 않습니다.</p>
                <p>2. 지정된 좌석 외의 자리를 무단으로 사용하거나 이동하지 않습니다.</p>
                <p>3. 학습 시간을 철저하게 지켜야 하며 무단 이탈, 취식, 전자기기 오남용 등의 행위를 하지 않습니다.</p>
                <p>4. {placeName || '꼼스카'} 내 모든 시설물은 깨끗이 사용하며, 고의 또는 과실로 파손 시 이에 대한 책임을 집니다.</p>
                <p>5. 지도 교사 및 운영 규정을 성실히 따르며, 위반 시 불이익이 있을 수 있음을 인지합니다.</p>
            </div>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[학습 태도 및 자기주도 학습]</p>
                <p>1. 스스로 학습 목표를 설정하고, 목표 달성을 위해 문제 해결 과정을 주도적으로 수행합니다.</p>
                <p>2. 자기주도학습을 단순한 체류 시간이 아닌 자기 성장의 시간으로 활용합니다.</p>
                <p>3. 올바른 학습 습관 형성을 위해 성실하고 책임감 있는 태도로 참여합니다.</p>
            </div>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[가정과 연계한 생활 지도]</p>
                <p>1. 효율적이고 건전한 학습 및 생활 습관을 형성할 수 있도록 가정과 연계하여 지도에 협조합니다.</p>
                <p>2. 학생과 학부모가 야간자율학습의 취지와 운영 방침을 충분히 이해하고 이에 동의합니다.</p>
            </div>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[안전 및 학교폭력 예방]</p>
                <p>1. 쾌적하고 안전한 학습 환경 조성을 위해 질서를 준수합니다.</p>
                <p>2. 학교폭력 예방 교육 및 안전 관리 지침을 성실히 따르며, 타인을 존중하는 태도를 유지합니다.</p>
                <p>3. 자기주도학습 종료 후, 곧바로 귀가합니다.</p>
            </div>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[감염병 예방 및 위생 수칙]</p>
                <p>1. 감염병 확산 예방을 위해 개인 위생 수칙 및 학교의 방역 지침을 철저히 준수합니다.</p>
                <p>2. 발열 및 이상 증상이 있을 경우 즉시 지도 교사에게 알립니다.</p>
            </div>
            <div className="space-y-2">
                <p className="text-[#1C1C1E] font-black">[개인정보 활용 동의]</p>
                <p>1. 자기주도학습 운영 및 서비스 제공을 위해 학생의 휴대전화 번호를 수집하는 것에 동의합니다.</p>
                <p>2. 수집된 개인정보는 로그인 및 신원 확인 용도로만 사용되며, 본 학년도 자기주도학습 운영 종료 후 자동 파기됩니다.</p>
            </div>
        </div>
    );
}
