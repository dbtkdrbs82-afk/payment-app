import { mountNxgAdminSchedules } from './nxg-admin-schedule-ui'
export async function renderPgAdminMobile(
    app: HTMLDivElement,
    supabase: any
  ) {
  
    const adminId =
      sessionStorage.getItem('admin_id') || ''
  
    const adminName =
      sessionStorage.getItem('admin_name') || ''
  
    const adminRole =
      sessionStorage.getItem('admin_role') || ''
  
  
    if (!adminId) {
      location.replace('/admin-login')
      return
    }
  
  
    /* NXG_MOBILE_ADMIN_BACK_GUARD_V4 */

    type MobileAdminPage =
      'merchant' | 'payment' | 'organization'

    const mobileAdminBackActive = () =>
      location.pathname === '/pg-admin-mobile' &&
      sessionStorage.getItem('admin_id') === adminId

    const normalizeMobilePage = (
      value: unknown
    ): MobileAdminPage => {
      if (value === 'payment') return 'payment'
      if (value === 'organization') {
        return 'organization'
      }
      return 'merchant'
    }

    const mobileAdminState = (
      page: MobileAdminPage,
      detailId: number | null = null
    ) => ({
      nxgMobileAdminV4: 'page',
      account: adminId,
      page,
      detailId
    })

    const isMobileAdminState = (state: any) =>
      state?.nxgMobileAdminV4 === 'page' &&
      state.account === adminId

    if (!isMobileAdminState(history.state)) {
      history.replaceState({
        nxgMobileAdminV4: 'root',
        account: adminId
      }, '', location.href)

      history.pushState(
        mobileAdminState(
          normalizeMobilePage(
            sessionStorage.getItem('mobile_admin_page')
          )
        ),
        '',
        location.href
      )
    }

    let mobileAdminHandleHistory = (_state: any) => {}

    const mobileAdminNavigate = (
      page: MobileAdminPage,
      detailId: number | null = null
    ) => {
      const current = history.state

      if (
        isMobileAdminState(current) &&
        current.page === page &&
        current.detailId === detailId
      ) return

      const state = mobileAdminState(page, detailId)

      history.pushState(state, '', location.href)
      mobileAdminHandleHistory(state)
    }

    window.addEventListener('popstate', event => {
      if (!mobileAdminBackActive()) return

      if (
        event.state?.nxgMobileAdminV4 === 'root' &&
        event.state?.account === adminId
      ) {
        history.forward()
        return
      }

      if (isMobileAdminState(event.state)) {
        mobileAdminHandleHistory(event.state)
      }
    })

    window.addEventListener('beforeunload', event => {
      if (!mobileAdminBackActive()) return

      event.preventDefault()
      event.returnValue = ''
    })

const escapeHtml = (
      value: unknown
    ) => {
      return String(
        value ?? ''
      )
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
    }
  
  
    const formatMoney = (
      value: unknown
    ) => {
      return Number(
        value || 0
      ).toLocaleString() + '원'
    }
  
  
    const formatDate = (
      value: unknown
    ) => {
  
      if (!value) {
        return '-'
      }
  
      try {
  
        return new Date(
          String(value)
        ).toLocaleString(
          'ko-KR',
          {
            timeZone:
              'Asia/Seoul'
          }
        )
  
      } catch {
  
        return String(value)
  
      }
  
    }
  
  
    const roleText = (
      role: string
    ) => {
  
      if (role === 'MASTER') {
        return '최고관리자'
      }
  
      if (role === 'BRANCH') {
        return '지사'
      }
  
      if (role === 'AGENCY') {
        return '대리점'
      }
  
      if (role === 'MANAGER') {
        return '담당자'
      }
  
      return role || '-'
    }
  
  
    const todayText =
      new Intl.DateTimeFormat(
        'en-CA',
        {
          timeZone:
            'Asia/Seoul',
  
          year:
            'numeric',
  
          month:
            '2-digit',
  
          day:
            '2-digit'
        }
      ).format(
        new Date()
      )
  
  
      let adminUsers: any[] = []


      try {
      
        const response =
          await fetch(
            '/api/admin-user-list',
            {
              method:
                'GET',
      
              credentials:
                'include',
      
              cache:
                'no-store'
            }
          )
      
      
        const result =
          await response.json()
      
      
        if (
          !response.ok ||
          !result?.success
        ) {
      
          throw new Error(
            result?.message ||
            '조직정보를 불러오지 못했습니다.'
          )
      
        }
      
      
        adminUsers =
          result.users || []
      
      
      } catch (error) {
      
        console.error(
          '모바일 관리자 조직정보 조회 오류:',
          error
        )
      
      
        alert(
          error instanceof Error
            ? error.message
            : '조직정보를 불러오지 못했습니다.'
        )
      
      
        return
      }
  
  
    const currentAdmin =
      adminUsers.find(
        (user: any) =>
          String(
            user.login_id || ''
          ).toUpperCase() ===
          adminId.toUpperCase()
      )
  
  
    if (
      !currentAdmin &&
      adminRole !== 'MASTER'
    ) {
  
      alert(
        '현재 관리자 정보를 확인하지 못했습니다.'
      )
  
      return
    }
  
  
    const currentAdminDbId =
      Number(
        currentAdmin?.id || 0
      )
  
  

    let allMerchants: any[] = []

    try {
      const response = await fetch(
        '/api/admin-merchant-list?view=mobile',
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store'
        }
      )

      const result = await response.json()

      if (!response.ok || !result?.success) {
        throw new Error(result?.message || 'Merchant lookup failed.')
      }

      allMerchants = (result.merchants || []).sort(
        (a: any, b: any) => Number(b.id) - Number(a.id)
      )

    } catch (error) {
      console.error(error)
      alert(error instanceof Error
        ? error.message
        : 'Merchant lookup failed.')
      return
    }

    const getVisibleMerchants = () => {
  
      let merchants =
        [
          ...(
            allMerchants ||
            []
          )
        ]
  
  
      if (
        adminRole ===
        'MANAGER'
      ) {
  
        merchants =
          merchants.filter(
            (merchant: any) =>
              Number(
                merchant
                  .manager_admin_id
              ) ===
              currentAdminDbId
          )
  
      }
  
  
      if (
        adminRole ===
        'AGENCY'
      ) {
  
        merchants =
          merchants.filter(
            (merchant: any) =>
              Number(
                merchant
                  .agency_admin_id
              ) ===
              currentAdminDbId
          )
  
      }
  
  
      if (
        adminRole ===
        'BRANCH'
      ) {
  
        merchants =
          merchants.filter(
            (merchant: any) =>
              Number(
                merchant
                  .branch_admin_id
              ) ===
              currentAdminDbId
          )
  
      }
  
  
      return merchants
    }
  
  
    const getVisibleAdminUsers =
      () => {
  
        if (
          adminRole ===
          'MASTER'
        ) {
  
          return [
            ...adminUsers
          ]
  
        }
  
  
        if (
          adminRole ===
          'BRANCH'
        ) {
  
          const branchId =
            currentAdminDbId
  
  
          const agencyIds =
            adminUsers
              .filter(
                (user: any) =>
                  user.role ===
                    'AGENCY' &&
                  Number(
                    user
                      .parent_admin_id
                  ) ===
                    branchId
              )
              .map(
                (user: any) =>
                  Number(
                    user.id
                  )
              )
  
  
          return adminUsers
            .filter(
              (user: any) =>
                Number(
                  user.id
                ) ===
                  branchId ||
  
                agencyIds.includes(
                  Number(
                    user.id
                  )
                ) ||
  
                (
                  user.role ===
                    'MANAGER' &&
                  (
                    Number(
                      user
                        .parent_admin_id
                    ) ===
                      branchId ||
  
                    agencyIds.includes(
                      Number(
                        user
                          .parent_admin_id
                      )
                    )
                  )
                )
            )
  
        }
  
  
        if (
          adminRole ===
          'AGENCY'
        ) {
  
          const agencyId =
            currentAdminDbId
  
  
          return adminUsers
            .filter(
              (user: any) =>
                Number(
                  user.id
                ) ===
                  agencyId ||
  
                (
                  user.role ===
                    'MANAGER' &&
                  Number(
                    user
                      .parent_admin_id
                  ) ===
                    agencyId
                )
            )
  
        }
  
  
        if (
          adminRole ===
          'MANAGER'
        ) {
  
          return adminUsers
            .filter(
              (user: any) =>
                Number(
                  user.id
                ) ===
                currentAdminDbId
            )
  
        }
  
  
        return []
  
      }
  
  
    const mobileStyle =
      `
      <style>
  
        body {
          margin: 0;
          background: #f2f5f9;
          font-family:
            Arial,
            "Noto Sans KR",
            sans-serif;
        }
  
        .nxg-mobile-admin {
          width: 100%;
          min-height: 100vh;
          background: #f2f5f9;
          color: #111827;
        }
  
        .nxg-mobile-admin-header {
          background: #071d38;
          color: white;
          padding:
            18px 18px 16px;
          position: sticky;
          top: 0;
          z-index: 50;
        }
  
        .nxg-mobile-admin-header-top {
          display: flex;
          align-items: center;
          justify-content:
            space-between;
          gap: 10px;
        }
  
        .nxg-mobile-admin-logo {
          font-size: 15px;
          font-weight: 900;
          letter-spacing: .5px;
          color: #46a5ff;
        }
  
        .nxg-mobile-admin-logout {
          border: 1px solid
            rgba(255,255,255,.3);
          background: #174981;
          color: white;
          border-radius: 8px;
          padding: 9px 12px;
          font-weight: 800;
        }
  
        .nxg-mobile-admin-user {
          margin-top: 10px;
        }
  
        .nxg-mobile-admin-user strong {
          display: block;
          font-size: 21px;
        }
  
        .nxg-mobile-admin-user span {
          display: inline-block;
          margin-top: 6px;
          background:
            rgba(255,255,255,.12);
          padding: 5px 9px;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 800;
        }
  
        .nxg-mobile-admin-tabs {
          display: grid;
          grid-template-columns:
            repeat(3, 1fr);
          gap: 8px;
          padding: 12px;
          background: white;
          border-bottom:
            1px solid #dbe3ec;
          position: sticky;
          top: 101px;
          z-index: 40;
        }
  
        .nxg-mobile-admin-tabs.event-master {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .nxg-mobile-admin-tabs.event-master .nxg-mobile-admin-tab {
          font-size: 12px;
        }
        .nxg-mobile-admin-tabs.manager {
          grid-template-columns:
            repeat(2, 1fr);
        }
  
        .nxg-mobile-admin-tab {
          min-height: 46px;
          border: 1px solid #cbd7e5;
          background: white;
          color: #17375e;
          border-radius: 9px;
          font-size: 14px;
          font-weight: 900;
        }
  
        .nxg-mobile-admin-tab.active {
          background: #174981;
          color: white;
          border-color: #174981;
        }
  
        .nxg-mobile-admin-content {
          padding: 14px;
        }
  
        .nxg-mobile-title {
          margin-bottom: 14px;
        }
  
        .nxg-mobile-title h2 {
          margin: 0;
          font-size: 21px;
        }
  
        .nxg-mobile-title p {
          margin:
            6px 0 0;
          color: #6b7280;
          font-size: 13px;
        }
  
        .nxg-mobile-summary {
          display: grid;
          grid-template-columns:
            repeat(2, 1fr);
          gap: 10px;
          margin-bottom: 14px;
        }
  
        .nxg-mobile-summary-card {
          background: white;
          border: 1px solid #d7e0ea;
          border-radius: 12px;
          padding: 15px;
          box-shadow:
            0 5px 18px
            rgba(25,50,80,.05);
        }
  
        .nxg-mobile-summary-card span {
          display: block;
          color: #6b7280;
          font-size: 12px;
          font-weight: 700;
        }
  
        .nxg-mobile-summary-card strong {
          display: block;
          margin-top: 8px;
          color: #083a73;
          font-size: 24px;
        }
  
        .nxg-mobile-summary-card.danger
        strong {
          color: #d7261e;
        }
  
        .nxg-mobile-filter {
          background: white;
          border: 1px solid #d7e0ea;
          border-radius: 12px;
          padding: 12px;
          margin-bottom: 14px;
        }
  
        .nxg-mobile-filter-grid {
          display: grid;
          grid-template-columns:
            1fr 1fr;
          gap: 8px;
        }
  
        .nxg-mobile-filter input,
        .nxg-mobile-filter select {
          width: 100%;
          box-sizing: border-box;
          height: 44px;
          border: 1px solid #cbd7e5;
          border-radius: 8px;
          padding: 0 10px;
          background: white;
          font-size: 14px;
        }
  
        .nxg-mobile-filter-button {
          width: 100%;
          height: 46px;
          margin-top: 9px;
          border: 0;
          border-radius: 8px;
          background: #174981;
          color: white;
          font-size: 14px;
          font-weight: 900;
        }
  
        .nxg-mobile-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
  
        .nxg-mobile-card {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid #d6e0ea;
          background: white;
          border-radius: 12px;
          padding: 15px;
          text-align: left;
          box-shadow:
            0 5px 16px
            rgba(25,50,80,.05);
        }
  
        button.nxg-mobile-card {
          cursor: pointer;
        }
  
        .nxg-mobile-card-top {
          display: flex;
          justify-content:
            space-between;
          align-items:
            flex-start;
          gap: 10px;
        }
  
        .nxg-mobile-card-title {
          color: #123f73;
          font-size: 17px;
          font-weight: 900;
        }
  
        .nxg-mobile-card-id {
          margin-top: 4px;
          color: #6b7280;
          font-size: 12px;
          font-weight: 700;
        }
  
        .nxg-mobile-status {
          flex: 0 0 auto;
          padding: 5px 8px;
          border-radius: 20px;
          background: #e9f2fc;
          color: #174981;
          font-size: 11px;
          font-weight: 900;
        }
  
        .nxg-mobile-card-info {
          display: grid;
          grid-template-columns:
            90px 1fr;
          gap: 7px 8px;
          margin-top: 14px;
          font-size: 13px;
        }
  
        .nxg-mobile-card-info span {
          color: #6b7280;
        }
  
        .nxg-mobile-card-info strong {
          word-break: break-all;
        }
  
        .nxg-mobile-empty {
          background: white;
          border: 1px solid #d7e0ea;
          border-radius: 12px;
          padding: 35px 20px;
          color: #777;
          text-align: center;
        }
  
        .nxg-mobile-back {
          width: 100%;
          height: 46px;
          margin-bottom: 12px;
          border: 1px solid #174981;
          border-radius: 9px;
          background: white;
          color: #174981;
          font-weight: 900;
        }
  
        .nxg-mobile-detail {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
  
        .nxg-mobile-detail-section {
          background: white;
          border: 1px solid #d7e0ea;
          border-radius: 12px;
          padding: 15px;
        }
  
        .nxg-mobile-detail-section h3 {
          margin:
            0 0 13px;
          color: #123f73;
          font-size: 16px;
        }
  
        .nxg-mobile-detail-row {
          display: grid;
          grid-template-columns:
            105px 1fr;
          gap: 8px;
          padding: 8px 0;
          border-bottom:
            1px solid #eef2f6;
          font-size: 13px;
        }
  
        .nxg-mobile-detail-row:last-child {
          border-bottom: 0;
        }
  
        .nxg-mobile-detail-row span {
          color: #777;
        }
  
        .nxg-mobile-detail-row strong {
          word-break: break-all;
        }
  
        .nxg-mobile-payment-amount {
          color: #174981;
          font-size: 18px;
          font-weight: 900;
        }
  
        .nxg-mobile-org-level {
          margin-bottom: 16px;
        }
  
        .nxg-mobile-org-level-title {
          margin-bottom: 8px;
          font-size: 15px;
          font-weight: 900;
          color: #123f73;
        }
  
        .nxg-mobile-org-card {
          background: white;
          border: 1px solid #d7e0ea;
          border-radius: 10px;
          padding: 13px;
          margin-bottom: 8px;
        }
  
        .nxg-mobile-org-card strong {
          font-size: 15px;
        }
  
        .nxg-mobile-org-card div {
          margin-top: 5px;
          color: #6b7280;
          font-size: 12px;
        }
  
        .nxg-mobile-section-count {
          margin-left: 6px;
          color: #6b7280;
          font-size: 12px;
        }
  
      </style>
    `
  
  
    app.innerHTML =
      mobileStyle +
      `
        <div class="nxg-mobile-admin">
  
          <header
            class="nxg-mobile-admin-header"
          >
  
            <div
              class="nxg-mobile-admin-header-top"
            >
  
              <div
                class="nxg-mobile-admin-logo"
              >
                XNG PICK
              </div>
  
              <button
                id="mobile-admin-logout"
                class="nxg-mobile-admin-logout"
                type="button"
              >
                로그아웃
              </button>
  
            </div>
  
            <div
              class="nxg-mobile-admin-user"
            >
  
              <strong>
                ${
                  escapeHtml(
                    adminName ||
                    adminId
                  )
                }
              </strong>
  
              <span>
                ${
                  escapeHtml(
                    roleText(
                      adminRole
                    )
                  )
                }
              </span>
  
            </div>
  
          </header>
  
  
          <nav
            class="nxg-mobile-admin-tabs ${adminRole === 'MASTER' ? 'event-master' : ''}"
          >
  
            <button
              type="button"
              class="
                nxg-mobile-admin-tab
                active
              "
              data-mobile-admin-page="merchant"
            >
              가맹점관리
            </button>
  
            <button
              type="button"
              class="
                nxg-mobile-admin-tab
              "
              data-mobile-admin-page="payment"
            >
              결제관리
            </button>
  

                  <button
                    type="button"
                    class="
                      nxg-mobile-admin-tab
                    "
                    data-mobile-admin-page="organization"
                  >
                    조직관리
                  </button>

  
            ${adminRole === 'MASTER' ? '<button type="button" class="nxg-mobile-admin-tab" data-mobile-admin-page="event">행사장관리</button>' : ''}
          </nav>
  
  
          <main
            id="mobile-admin-content"
            class="nxg-mobile-admin-content"
          >
          </main>
  
        </div>
      `
  
  
    mountNxgAdminSchedules('mobile')

    const content =
      document.querySelector<HTMLDivElement>(
        '#mobile-admin-content'
      )!
  
  
    document
      .querySelector(
        '#mobile-admin-logout'
      )
      ?.addEventListener(
        'click',
        async () => {
  
          if (
            !confirm(
              '로그아웃 하시겠습니까?'
            )
          ) {
            return
          }
  
  
          try {
  
            await fetch(
              '/api/admin-logout',
              {
                method:
                  'POST',
  
                credentials:
                  'include'
              }
            )
  
          } catch (
            error
          ) {
  
            console.error(
              '관리자 로그아웃 오류:',
              error
            )
  
          }
  
  
          sessionStorage.removeItem(
            'admin_id'
          )
  
          sessionStorage.removeItem(
            'admin_name'
          )
  
          sessionStorage.removeItem(
            'admin_role'
          )
  
  
          location.href =
  '/pg-admin-mobile-login'
  
        }
      )
  
  
    const renderMerchantDetail =
      (
        merchant: any
      ) => {
  
        content.innerHTML =
          `
            <button
              type="button"
              id="mobile-merchant-back"
              class="nxg-mobile-back"
            >
              이전
            </button>
  
            <div
              class="nxg-mobile-title"
            >
  
              <h2>
                ${
                  escapeHtml(
                    merchant
                      .merchant_name ||
                    '가맹점'
                  )
                }
              </h2>
  
              <p>
                MER${
                  String(
                    merchant.id
                  ).padStart(
                    4,
                    '0'
                  )
                }
              </p>
  
            </div>
  
  
            <div
              class="nxg-mobile-detail"
            >
  
              <section
                class="
                  nxg-mobile-detail-section
                "
              >
  
                <h3>
                  기본정보
                </h3>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>상태</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant.status ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>대표자</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant.owner_name ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>연락처</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant.phone ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>사업자번호</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .business_number ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>유형</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .merchant_type ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
              </section>
  
  
              <section
                class="
                  nxg-mobile-detail-section
                "
              >
  
                <h3>
                  결제 / 정산
                </h3>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>PG</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .pg_company ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>수수료율</span>
                  <strong>
                    ${
                      Number(
                        merchant
                          .fee_rate ||
                        0
                      )
                    }%
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>정산주기</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .settlement_cycle ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
              </section>
  
  
              <section
                class="
                  nxg-mobile-detail-section
                "
              >
  
                <h3>
                  조직정보
                </h3>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>지사</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .branch_admin_name ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>대리점</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .agency_admin_name ||
                        merchant
                          .agency_name ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
                <div
                  class="
                    nxg-mobile-detail-row
                  "
                >
                  <span>담당자</span>
                  <strong>
                    ${
                      escapeHtml(
                        merchant
                          .manager_admin_name ||
                        '-'
                      )
                    }
                  </strong>
                </div>
  
              </section>
  
            </div>
          `
  
  

        // NXG_MOBILE_BASIC_EDIT
        if (['BRANCH', 'AGENCY', 'MANAGER'].includes(adminRole)) {
          const section = content.querySelector(
            '.nxg-mobile-detail-section'
          );

          section?.insertAdjacentHTML(
            'beforeend',
            '<details style="margin-top:16px">' +
            '<summary style="cursor:pointer;font-weight:700;color:#174981">' +
            '상호 · 연락처 수정</summary>' +
            '<form id="nxg-mobile-basic-edit" style="display:grid;gap:10px;margin-top:12px">' +
            '<label>상호</label>' +
            '<input name="merchant_name" style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #ddd;border-radius:8px">' +
            '<label>연락처</label>' +
            '<input name="phone" type="tel" style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #ddd;border-radius:8px">' +
            '<button type="submit" style="padding:12px;border:0;border-radius:8px;background:#174981;color:white;font-weight:700">저장</button>' +
            '</form></details>'
          );

          const form = content.querySelector<HTMLFormElement>(
            '#nxg-mobile-basic-edit'
          );

          if (form) {
            const nameInput = form.querySelector<HTMLInputElement>(
              '[name="merchant_name"]'
            )!;
            const phoneInput = form.querySelector<HTMLInputElement>(
              '[name="phone"]'
            )!;
            const saveButton = form.querySelector<HTMLButtonElement>(
              'button[type="submit"]'
            )!;

            nameInput.value = String(merchant.merchant_name ?? '');
            phoneInput.value = String(merchant.phone ?? '');

            form.addEventListener('submit', async event => {
              event.preventDefault();

              if (saveButton.disabled) return;

              const data: Record<string, string> = {};
              const name = nameInput.value.trim();
              const phone = phoneInput.value.trim();

              if (name !== String(merchant.merchant_name ?? '').trim()) {
                data.merchant_name = name;
              }

              if (phone !== String(merchant.phone ?? '').trim()) {
                data.phone = phone;
              }

              if (!Object.keys(data).length) {
                alert('변경된 정보가 없습니다.');
                return;
              }

              if (Object.values(data).some(value => !value)) {
                alert('변경할 정보를 입력해주세요.');
                return;
              }

              saveButton.disabled = true;

              try {
                const response = await fetch(
                  '/api/admin-merchant-update',
                  {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                      mode: 'mobile_basic',
                      merchantId: Number(merchant.id),
                      data
                    })
                  }
                );

                const result = await response.json();

                if (!response.ok || !result.success) {
                  throw new Error(
                    result.message || '저장 실패'
                  );
                }

                Object.assign(merchant, result.merchant);

                if (form.isConnected) {
                  alert('변경사항이 저장되었습니다.');
                  renderMerchantDetail(merchant);
                }
              } catch (error) {
                if (form.isConnected) {
                  alert(
                    error instanceof Error
                      ? error.message
                      : '저장에 실패했습니다.'
                  );
                }
              } finally {
                saveButton.disabled = false;
              }
            });
          }
        }

        document
          .querySelector(
            '#mobile-merchant-back'
          )
          ?.addEventListener(
            'click',
            () => {
              history.back()
            }
          )
  
      }
  
  
    const renderMerchantPage =
      async () => {
  
        const visibleMerchants =
          getVisibleMerchants()
  
  
        const waitingCount =
          visibleMerchants.filter(
            (merchant: any) =>
              merchant.status ===
              '신청'
          ).length
  
  
        const approvedCount =
          visibleMerchants.filter(
            (merchant: any) =>
              [
                '승인',
                '승인완료',
                '운영',
                '대기'
              ].includes(
                merchant.status || ''
              )
          ).length
  
  
        const rejectedCount =
          visibleMerchants.filter(
            (merchant: any) =>
              merchant.status ===
              '반려'
          ).length
  
  
        content.innerHTML =
          `
            <div
              class="nxg-mobile-title"
            >
              <h2>
                가맹점관리
              </h2>
  
              <p>
                권한 범위 내 가맹점을 조회합니다.
              </p>
            </div>
  
  
            <div
              class="nxg-mobile-summary"
            >
  
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  전체 가맹점
                </span>
  
                <strong>
                  ${
                    visibleMerchants.length
                  }건
                </strong>
              </div>
  
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  신청대기
                </span>
  
                <strong>
                  ${
                    waitingCount
                  }건
                </strong>
              </div>
  
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  승인완료
                </span>
  
                <strong>
                  ${
                    approvedCount
                  }건
                </strong>
              </div>
  
              <div
                class="
                  nxg-mobile-summary-card
                  danger
                "
              >
                <span>
                  반려
                </span>
  
                <strong>
                  ${
                    rejectedCount
                  }건
                </strong>
              </div>
  
            </div>
  
                        ${
              adminRole !== 'MASTER'
                ? `
                  <button
                    id="mobile-manager-apply-link"
                    class="nxg-mobile-filter-button"
                    type="button"
                    style="margin:0 0 14px;"
                  >
                    🔗 가입신청서 링크 생성
                  </button>
                `
                : ''
            }
  
            <div
              class="nxg-mobile-filter"
            >
  
              <div
                class="
                  nxg-mobile-filter-grid
                "
              >
  
                <select
                  id="mobile-merchant-status"
                >
                  <option value="">
                    전체 상태
                  </option>
  
                  <option value="신청">
                    신청
                  </option>
  
                  <option value="운영">
                    운영
                  </option>
  
                  <option value="반려">
                    반려
                  </option>
                </select>
  
                <input
                  id="mobile-merchant-keyword"
                  placeholder="가맹점명 / 대표자 / 연락처"
                />
  
              </div>
  
              <button
                id="mobile-merchant-search"
                class="
                  nxg-mobile-filter-button
                "
                type="button"
              >
                검색
              </button>
  
            </div>
  
  
            <div
              id="mobile-merchant-list"
              class="nxg-mobile-list"
            >
            </div>
          `
          document
          .querySelector('#mobile-manager-apply-link')
          ?.addEventListener('click', async () => {
            try {
              const response = await fetch(
                '/api/admin-my-apply-ref',
                {
                  method: 'GET',
                  credentials: 'include',
                  cache: 'no-store'
                }
              )

              const result = await response.json()

              if (!response.ok || !result?.success) {
                alert(
                  result?.message ||
                  '담당자 정보를 확인하지 못했습니다.'
                )
                return
              }

              const ref = String(result.ref || '')
  .replace(/[^0-9]/g, '')
  .replace(/^010/, '')

              if (!ref) {
                alert('담당자 연락처가 등록되지 않았습니다.')
                return
              }

              const applyUrl =
                'https://payment-app-ybtf.vercel.app/merchant-apply-form?ref=' +
                encodeURIComponent(ref)

              try {
                await navigator.clipboard.writeText(applyUrl)

                alert(
                  '담당자 전용 가입신청서 링크가 복사되었습니다.\n\n' +
                  applyUrl
                )
              } catch {
                prompt(
                  '링크를 길게 눌러 복사해주세요.',
                  applyUrl
                )
              }

            } catch (error) {
              console.error(
                '가입신청서 링크 생성 오류:',
                error
              )

              alert(
                '가입신청서 링크 생성에 실패했습니다.'
              )
            }
          })
  
        const renderMerchantCards =
          () => {
  
            const status =
              document.querySelector<HTMLSelectElement>(
                '#mobile-merchant-status'
              )?.value || ''
  
  
            const keyword =
              (
                document.querySelector<HTMLInputElement>(
                  '#mobile-merchant-keyword'
                )?.value || ''
              )
                .trim()
                .toLowerCase()
  
  
            let merchants =
              [
                ...visibleMerchants
              ]
  
  
            if (status) {
  
              merchants =
                merchants.filter(
                  (merchant: any) =>
                    String(
                      merchant.status ||
                      ''
                    ) ===
                    status
                )
  
            }
  
  
            if (keyword) {
  
              merchants =
                merchants.filter(
                  (merchant: any) => {
  
                    const text =
                      [
                        merchant
                          .merchant_name,
                        merchant
                          .owner_name,
                        merchant.phone,
                        merchant
                          .business_number,
                        merchant
                          .merchant_login_id
                      ]
                        .join(' ')
                        .toLowerCase()
  
  
                    return text.includes(
                      keyword
                    )
  
                  }
                )
  
            }
  
  
            const list =
              document.querySelector<HTMLDivElement>(
                '#mobile-merchant-list'
              )
  
  
            if (!list) {
              return
            }
  
  
            if (
              merchants.length ===
              0
            ) {
  
              list.innerHTML =
                `
                  <div
                    class="nxg-mobile-empty"
                  >
                    조회된 가맹점이 없습니다.
                  </div>
                `
  
              return
            }
  
  
            list.innerHTML =
              merchants
                .map(
                  (merchant: any) =>
                    `
                      <button
                        type="button"
                        class="
                          nxg-mobile-card
                          mobile-merchant-card
                        "
                        data-id="${
                          merchant.id
                        }"
                      >
  
                        <div
                          class="
                            nxg-mobile-card-top
                          "
                        >
  
                          <div>
  
                            <div
                              class="
                                nxg-mobile-card-title
                              "
                            >
                              ${
                                escapeHtml(
                                  merchant
                                    .merchant_name ||
                                  '-'
                                )
                              }
                            </div>
  
                            <div
                              class="
                                nxg-mobile-card-id
                              "
                            >
                              MER${
                                String(
                                  merchant.id
                                ).padStart(
                                  4,
                                  '0'
                                )
                              }
                            </div>
  
                          </div>
  
                          <span
                            class="
                              nxg-mobile-status
                            "
                          >
                            ${
                              escapeHtml(
                                merchant.status ||
                                '-'
                              )
                            }
                          </span>
  
                        </div>
  
  
                        <div
                          class="
                            nxg-mobile-card-info
                          "
                        >
  
                          <span>
                            대표자
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                merchant
                                  .owner_name ||
                                '-'
                              )
                            }
                          </strong>
  
                          <span>
                            연락처
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                merchant.phone ||
                                '-'
                              )
                            }
                          </strong>
  
                          <span>
                            수수료
                          </span>
  
                          <strong>
                            ${
                              Number(
                                merchant
                                  .fee_rate ||
                                0
                              )
                            }%
                          </strong>
  
                          <span>
                            정산주기
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                merchant
                                  .settlement_cycle ||
                                '-'
                              )
                            }
                          </strong>
  
                        </div>
  
                      </button>
                    `
                )
                .join('')
  
  
            document
              .querySelectorAll<HTMLElement>(
                '.mobile-merchant-card'
              )
              .forEach(
                (card) => {
  
                  card
                    .addEventListener(
                      'click',
                      () => {
  
                        const id =
                          Number(
                            card
                              .dataset
                              .id ||
                            0
                          )
  
  
                        const merchant =
                          visibleMerchants
                            .find(
                              (
                                item:
                                any
                              ) =>
                                Number(
                                  item.id
                                ) ===
                                id
                            )
  
  
                        if (
                          merchant
                        ) {
  
                          mobileAdminNavigate('merchant', Number(merchant.id))
  
                        }
  
                      }
                    )
  
                }
              )
  
          }
  
  
        document
          .querySelector(
            '#mobile-merchant-search'
          )
          ?.addEventListener(
            'click',
            renderMerchantCards
          )
  
  
        renderMerchantCards()
  
      }
  
  
    const renderPaymentPage =
      async () => {
  
        const visibleMerchants =
          getVisibleMerchants()
  
  
        const merchantIds =
          new Set(
            visibleMerchants
              .map(
                (merchant: any) =>
                  Number(
                    merchant.id
                  )
              )
          )
  
  
        const {
          data: paymentData,
          error: paymentError
        } =
          await supabase
            .from(
              'payments'
            )
            .select('*')
            .order(
              'created_at',
              {
                ascending:
                  false
              }
            )
  
  
        if (paymentError) {
  
          alert(
            '결제내역을 불러오지 못했습니다.\n' +
            paymentError.message
          )
  
          return
        }
  
  
        let visiblePayments =
          (
            paymentData ||
            []
          ).filter(
            (payment: any) =>
              merchantIds.has(
                Number(
                  payment
                    .merchant_id
                )
              )
          )
  
  
        if (
          adminRole ===
          'MASTER'
        ) {
  
          visiblePayments =
            paymentData ||
            []
  
        }
  
  
        content.innerHTML =
          `
            <div
              class="nxg-mobile-title"
            >
  
              <h2>
                결제관리
              </h2>
  
              <p>
                조직 권한 범위의 결제내역입니다.
              </p>
  
            </div>
  
  
            <div
              class="nxg-mobile-filter"
            >
  
              <div
                class="
                  nxg-mobile-filter-grid
                "
              >
  
                <input
                  id="mobile-payment-start"
                  type="date"
                  value="${todayText}"
                />
  
                <input
                  id="mobile-payment-end"
                  type="date"
                  value="${todayText}"
                />
  
                <select
                  id="mobile-payment-pg"
                >
                  <option value="">
                    전체 PG
                  </option>
  
                  <option value="토스">
                    토스
                  </option>
  
                  <option value="코페이">
                    코페이
                  </option>
                </select>
  
                <input
                  id="mobile-payment-keyword"
                  placeholder="가맹점 / 승인번호 / 주문번호"
                />
  
              </div>
  
              <button
                id="mobile-payment-search"
                class="
                  nxg-mobile-filter-button
                "
                type="button"
              >
                조회
              </button>
  
            </div>
  
  
            <div
              id="mobile-payment-summary"
              class="nxg-mobile-summary"
            >
            </div>
  
  
            <div
              id="mobile-payment-list"
              class="nxg-mobile-list"
            >
            </div>
          `
  
  
        const renderPaymentCards =
          () => {
  
            const startDate =
              document.querySelector<HTMLInputElement>(
                '#mobile-payment-start'
              )?.value || ''
  
  
            const endDate =
              document.querySelector<HTMLInputElement>(
                '#mobile-payment-end'
              )?.value || ''
  
  
            const pg =
              document.querySelector<HTMLSelectElement>(
                '#mobile-payment-pg'
              )?.value || ''
  
  
            const keyword =
              (
                document.querySelector<HTMLInputElement>(
                  '#mobile-payment-keyword'
                )?.value || ''
              )
                .trim()
                .toLowerCase()
  
  
            let payments =
              [
                ...visiblePayments
              ]
  
  
            if (startDate) {
  
              payments =
                payments.filter(
                  (payment: any) =>
                    String(
                      payment
                        .created_at ||
                      ''
                    )
                      .slice(
                        0,
                        10
                      ) >=
                      startDate
                )
  
            }
  
  
            if (endDate) {
  
              payments =
                payments.filter(
                  (payment: any) =>
                    String(
                      payment
                        .created_at ||
                      ''
                    )
                      .slice(
                        0,
                        10
                      ) <=
                      endDate
                )
  
            }
  
  
            if (pg) {
  
              payments =
                payments.filter(
                  (payment: any) =>
                    String(
                      payment
                        .pg_company ||
                      ''
                    ).includes(
                      pg
                    )
                )
  
            }
  
  
            if (keyword) {
  
              payments =
                payments.filter(
                  (payment: any) => {
  
                    const text =
                      [
                        payment
                          .merchant_name,
                        payment
                          .approval_number,
                        payment
                          .order_number,
                        payment
                          .order_id,
                        payment
                          .sender_name
                      ]
                        .join(' ')
                        .toLowerCase()
  
  
                    return text.includes(
                      keyword
                    )
  
                  }
                )
  
            }
  
  
            const normalPayments =
              payments.filter(
                (payment: any) =>
                  payment.status ===
                    'paid' ||
                  payment.status ===
                    '승인'
              )
  
  
            const totalAmount =
              normalPayments.reduce(
                (
                  sum: number,
                  payment: any
                ) =>
                  sum +
                  Number(
                    payment.amount ||
                    0
                  ),
                0
              )
  
  
            const summary =
              document.querySelector<HTMLDivElement>(
                '#mobile-payment-summary'
              )
  
  
            if (summary) {
  
              summary.innerHTML =
                `
                  <div
                    class="
                      nxg-mobile-summary-card
                    "
                  >
                    <span>
                      결제건수
                    </span>
  
                    <strong>
                      ${
                        normalPayments
                          .length
                      }건
                    </strong>
                  </div>
  
                  <div
                    class="
                      nxg-mobile-summary-card
                    "
                  >
                    <span>
                      승인금액
                    </span>
  
                    <strong
                      style="
                        font-size:18px;
                      "
                    >
                      ${
                        formatMoney(
                          totalAmount
                        )
                      }
                    </strong>
                  </div>
                `
  
            }
  
  
            const list =
              document.querySelector<HTMLDivElement>(
                '#mobile-payment-list'
              )
  
  
            if (!list) {
              return
            }
  
  
            if (
              payments.length ===
              0
            ) {
  
              list.innerHTML =
                `
                  <div
                    class="nxg-mobile-empty"
                  >
                    결제내역이 없습니다.
                  </div>
                `
  
              return
            }
  
  
            list.innerHTML =
              payments
                .map(
                  (payment: any) =>
                    `
                      <div
                        class="nxg-mobile-card"
                      >
  
                        <div
                          class="
                            nxg-mobile-card-top
                          "
                        >
  
                          <div>
  
                            <div
                              class="
                                nxg-mobile-card-title
                              "
                            >
                              ${
                                escapeHtml(
                                  payment
                                    .merchant_name ||
                                  '-'
                                )
                              }
                            </div>
  
                            <div
                              class="
                                nxg-mobile-card-id
                              "
                            >
                              ${
                                escapeHtml(
                                  payment
                                    .order_number ||
                                  payment
                                    .order_id ||
                                  '-'
                                )
                              }
                            </div>
  
                          </div>
  
                          <span
                            class="
                              nxg-mobile-status
                            "
                          >
                            ${
                              payment.status ===
                              'paid'
                                ? '승인'
                                : payment.status ===
                                  'cancel'
                                  ? '취소'
                                  : escapeHtml(
                                      payment.status ||
                                      '-'
                                    )
                            }
                          </span>
  
                        </div>
  
  
                        <div
                          style="
                            margin-top:14px;
                          "
                          class="
                            nxg-mobile-payment-amount
                          "
                        >
                          ${
                            formatMoney(
                              payment.amount
                            )
                          }
                        </div>
  
  
                        <div
                          class="
                            nxg-mobile-card-info
                          "
                        >
  
                          <span>
                            PG
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                payment
                                  .pg_company ||
                                '-'
                              )
                            }
                          </strong>
  
                          <span>
                            승인번호
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                payment
                                  .approval_number ||
                                '-'
                              )
                            }
                          </strong>
  
                          <span>
                            결제방법
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                payment
                                  .payment_method ||
                                '-'
                              )
                            }
                          </strong>
  
                          <span>
                            결제일시
                          </span>
  
                          <strong>
                            ${
                              escapeHtml(
                                formatDate(
                                  payment
                                    .approved_at ||
                                  payment
                                    .created_at
                                )
                              )
                            }
                          </strong>
  
                        </div>
  
                      </div>
                    `
                )
                .join('')
  
          }
  
  
        document
          .querySelector(
            '#mobile-payment-search'
          )
          ?.addEventListener(
            'click',
            renderPaymentCards
          )
  
  
        renderPaymentCards()
  
      }
  
  
      const renderOrganizationPage =
      async () => {
    
        const visibleAdmins =
          getVisibleAdminUsers()
    
    
        const branches =
          visibleAdmins.filter(
            (user: any) =>
              user.role ===
              'BRANCH'
          )
    
    
        const agencies =
          visibleAdmins.filter(
            (user: any) =>
              user.role ===
              'AGENCY'
          )
    
    
        const managers =
          visibleAdmins.filter(
            (user: any) =>
              user.role ===
              'MANAGER'
          )
    
    
        const visibleMerchants =
          getVisibleMerchants()
    
    

        let orgPayments: any[] = []

        try {
          const response = await fetch(
            '/api/admin-organization-data',
            {
              method: 'GET',
              credentials: 'include',
              cache: 'no-store'
            }
          )

          const result = await response.json()

          if (!response.ok || !result?.success) {
            throw new Error(
              result?.message || 'Organization lookup failed.'
            )
          }

          const allowedIds = new Set(
            visibleMerchants.map(
              (merchant: any) => Number(merchant.id)
            )
          )

          orgPayments = (result.payments || []).filter(
            (payment: any) =>
              allowedIds.has(Number(payment.merchant_id))
          )

        } catch (error) {
          console.error(error)
          alert('\uC870\uC9C1 \uB9E4\uCD9C\uC815\uBCF4\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.')
          return
        }

        const getOrgCommissionRate =
          (
            adminUser: any,
            settlementCycle: string
          ) => {
    
            if (!adminUser) {
              return 0
            }
    
    
            if (
              settlementCycle ===
              '1일'
            ) {
    
              return Number(
                adminUser
                  .commission_rate_1day ||
                0
              )
    
            }
    
    
            if (
              settlementCycle ===
              '3일'
            ) {
    
              return Number(
                adminUser
                  .commission_rate_3day ||
                0
              )
    
            }
    
    
            if (
              settlementCycle ===
              '7일'
            ) {
    
              return Number(
                adminUser
                  .commission_rate_7day ||
                0
              )
    
            }
    
    
            return Number(
              adminUser
                .commission_rate_4day ||
              0
            )
    
          }
    
    
        const getMerchantMonthSales =
          (
            merchantId: number
          ) => {
    
            const now =
              new Date()
    
    
            const currentMonthStart =
              new Date(
                now.getFullYear(),
                now.getMonth(),
                1,
                0,
                0,
                0,
                0
              )
    
    
            const nextMonthStart =
              new Date(
                now.getFullYear(),
                now.getMonth() + 1,
                1,
                0,
                0,
                0,
                0
              )
    
    
            return orgPayments
              .filter(
                (payment: any) => {
    
                  if (
                    Number(
                      payment.merchant_id
                    ) !==
                    merchantId
                  ) {
    
                    return false
    
                  }
    
    
                  const paymentDate =
                    new Date(
                      payment.approved_at ||
                      payment.created_at
                    )
    
    
                  return (
                    paymentDate >=
                      currentMonthStart &&
                    paymentDate <
                      nextMonthStart
                  )
    
                }
              )
              .reduce(
                (
                  sum: number,
                  payment: any
                ) =>
                  sum +
                  Number(
                    payment.amount ||
                    0
                  ),
                0
              )
    
          }
    
    
        const getOrgSummary =
          (
            user: any
          ) => {
    
            let targetMerchants:
              any[] = []
    
    
            if (
              user.role ===
              'MANAGER'
            ) {
    
              targetMerchants =
                visibleMerchants.filter(
                  (merchant: any) =>
                    Number(
                      merchant
                        .manager_admin_id
                    ) ===
                    Number(
                      user.id
                    )
                )
    
            }
    
    
            if (
              user.role ===
              'AGENCY'
            ) {
    
              const agencyManagers =
                adminUsers.filter(
                  (manager: any) =>
                    manager.role ===
                      'MANAGER' &&
                    Number(
                      manager
                        .parent_admin_id
                    ) ===
                    Number(
                      user.id
                    )
                )
    
    
              const managerIds =
                agencyManagers.map(
                  (manager: any) =>
                    Number(
                      manager.id
                    )
                )
    
    
              targetMerchants =
                visibleMerchants.filter(
                  (merchant: any) =>
                    Number(
                      merchant
                        .agency_admin_id
                    ) ===
                      Number(
                        user.id
                      ) ||
    
                    managerIds.includes(
                      Number(
                        merchant
                          .manager_admin_id
                      )
                    )
                )
    
            }
    
    
            if (
              user.role ===
              'BRANCH'
            ) {
    
              const branchAgencies =
                adminUsers.filter(
                  (agency: any) =>
                    agency.role ===
                      'AGENCY' &&
                    Number(
                      agency
                        .parent_admin_id
                    ) ===
                    Number(
                      user.id
                    )
                )
    
    
              const agencyIds =
                branchAgencies.map(
                  (agency: any) =>
                    Number(
                      agency.id
                    )
                )
    
    
              const branchManagers =
                adminUsers.filter(
                  (manager: any) =>
                    manager.role ===
                      'MANAGER' &&
                    (
                      Number(
                        manager
                          .parent_admin_id
                      ) ===
                        Number(
                          user.id
                        ) ||
    
                      agencyIds.includes(
                        Number(
                          manager
                            .parent_admin_id
                        )
                      )
                    )
                )
    
    
              const managerIds =
                branchManagers.map(
                  (manager: any) =>
                    Number(
                      manager.id
                    )
                )
    
    
              targetMerchants =
                visibleMerchants.filter(
                  (merchant: any) =>
                    Number(
                      merchant
                        .branch_admin_id
                    ) ===
                      Number(
                        user.id
                      ) ||
    
                    agencyIds.includes(
                      Number(
                        merchant
                          .agency_admin_id
                      )
                    ) ||
    
                    managerIds.includes(
                      Number(
                        merchant
                          .manager_admin_id
                      )
                    )
                )
    
            }
    
    
            let totalSales =
              0
    
            let commissionAmount =
              0
    
    
            targetMerchants.forEach(
              (merchant: any) => {
    
                const sales =
                  getMerchantMonthSales(
                    Number(
                      merchant.id
                    )
                  )
    
    
                if (
                  sales <= 0
                ) {
                  return
                }
    
    
                const settlementCycle =
                  String(
                    merchant
                      .settlement_cycle ||
                    '4일'
                  )
    
    
                const rate =
                  getOrgCommissionRate(
                    user,
                    settlementCycle
                  )
    
    
                totalSales +=
                  sales
    
    
                commissionAmount +=
                  Math.floor(
                    sales *
                    rate /
                    100
                  )
    
              }
            )
    
    
            return {
              totalSales,
              commissionAmount
            }
    
          }
    
    

        if (adminRole === 'MANAGER') {
          if (!mobileAdminBackActive() ||
              history.state?.page !== 'organization') return

          const own = visibleAdmins.find(
            (user: any) =>
              user.role === 'MANAGER' &&
              Number(user.id) === currentAdminDbId
          )

          if (!own) {
            content.textContent =
              '\uB2F4\uB2F9\uC790 \uC815\uBCF4\uB97C \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.'
            return
          }

          const ownMerchants = visibleMerchants.filter(
            (merchant: any) =>
              Number(merchant.manager_admin_id) === currentAdminDbId
          )

          const ownIds = new Set(
            ownMerchants.map(
              (merchant: any) => Number(merchant.id)
            )
          )

          const month = new Date(
            Date.now() + 9 * 60 * 60 * 1000
          ).toISOString().slice(0, 7)

          const salesMap = new Map<number, number>()

          for (const payment of orgPayments) {
            const id = Number(payment.merchant_id)

            if (!ownIds.has(id)) continue
            if (payment.status !== 'paid') continue

            const time = new Date(payment.created_at).getTime()

            if (!Number.isFinite(time)) continue

            const paymentMonth = new Date(
              time + 9 * 60 * 60 * 1000
            ).toISOString().slice(0, 7)

            if (paymentMonth !== month) continue

            salesMap.set(
              id,
              (salesMap.get(id) || 0) +
              Number(payment.amount || 0)
            )
          }

          let totalSales = 0
          let commissionAmount = 0

          for (const merchant of ownMerchants) {
            const sales = salesMap.get(
              Number(merchant.id)
            ) || 0

            const rate = getOrgCommissionRate(
              own,
              String(merchant.settlement_cycle || '4\uC77C')
            )

            totalSales += sales
            commissionAmount += Math.floor(sales * rate / 100)
          }

          const money = (value: number) =>
            value.toLocaleString() + '\uC6D0'

          const card = (label: string, value: string) =>
            '<div class="nxg-mobile-summary-card">' +
            '<span>' + label + '</span>' +
            '<strong>' + value + '</strong></div>'

          content.innerHTML =
            '<div class="nxg-mobile-title">' +
            '<h2>\uBCF8\uC778 \uC2E4\uC801</h2>' +
            '<p>' + escapeHtml(own.admin_name || adminId) +
            ' / ' + month + '</p></div>' +
            '<div class="nxg-mobile-summary">' +
            card('\uB2F4\uB2F9 \uAC00\uB9F9\uC810',
              ownMerchants.length + '\uACF3') +
            card('\uB2F9\uC6D4 \uCD1D\uB9E4\uCD9C',
              money(totalSales)) +
            '</div>' +
            card('\uB2F9\uC6D4 \uC608\uC0C1 \uC218\uC218\uB8CC',
              money(commissionAmount)) +
            '<div class="nxg-mobile-org-card" style="margin-top:14px">' +
            '<strong>\uBCF8\uC778 \uC218\uC218\uB8CC\uC728</strong>' +
            [1, 3, 4, 7].map(day =>
              '<div style="padding:8px 0;font-size:15px">' +
              day + '\uC77C : ' +
              getOrgCommissionRate(own, day + '\uC77C') +
              '%</div>'
            ).join('') +
            '</div>' +
            '<div class="nxg-mobile-org-card" style="margin-top:14px">' +
            '<strong>\uB2F4\uB2F9 \uAC00\uB9F9\uC810 (' +
            ownMerchants.length + '\uACF3)</strong>' +
            (ownMerchants.length
              ? ownMerchants.map((merchant: any, index: number) => {
                  const sales = salesMap.get(Number(merchant.id)) || 0

                  return '<div style="display:flex;align-items:center;' +
                    'justify-content:space-between;gap:10px;' +
                    'padding:12px 0;border-bottom:1px solid #e5e7eb">' +
                    '<div style="flex:1;min-width:0;margin:0">' +
                    '<strong style="font-size:13px">' +
                    (index + 1) + '. ' +
                    escapeHtml(merchant.merchant_name || '-') +
                    '</strong>' +
                    '<div>' +
                    escapeHtml(merchant.merchant_login_id || '-') +
                    '</div></div>' +
                    '<span style="text-align:right;white-space:nowrap;' +
                    'font-weight:700;color:' +
                    (sales > 0 ? '#174981' : '#9ca3af') + '">' +
                    '<small style="display:block;font-weight:400">' +
                    '\uB2F9\uC6D4\uB9E4\uCD9C</small>' +
                    money(sales) +
                    '</span></div>'
                }).join('')
              : '<div>\uB2F4\uB2F9 \uAC00\uB9F9\uC810\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.</div>') +
            '<div style="display:flex;justify-content:space-between;' +
            'padding-top:14px;color:#174981;font-weight:800">' +
            '<span>\uB2F9\uC6D4 \uCD1D\uB9E4\uCD9C</span>' +
            '<span>' + money(totalSales) + '</span></div>' +
            '</div>'

          return
        }

        content.innerHTML =
          `
            <div
              class="nxg-mobile-title"
            >
    
              <h2>
                조직관리
              </h2>
    
              <p>
                PC 관리자와 동일한 조직 권한으로 조회합니다.
              </p>
              ${(adminRole === 'BRANCH' || adminRole === 'AGENCY') ?                  '<button type="button" id="nxg-mobile-org-create" style="margin-top:10px;padding:11px 16px;border:0;border-radius:9px;background:#174981;color:#fff;font-weight:700">+ 조직 등록</button>' : ''}
    
            </div>
    
    
            <div
              class="nxg-mobile-summary"
            >
    
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  지사
                </span>
    
                <strong>
                  ${
                    branches.length
                  }
                </strong>
              </div>
    
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  대리점
                </span>
    
                <strong>
                  ${
                    agencies.length
                  }
                </strong>
              </div>
    
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  담당자
                </span>
    
                <strong>
                  ${
                    managers.length
                  }
                </strong>
              </div>
    
              <div
                class="
                  nxg-mobile-summary-card
                "
              >
                <span>
                  가맹점
                </span>
    
                <strong>
                  ${
                    visibleMerchants
                      .length
                  }
                </strong>
              </div>
    
            </div>
    
    
            <section
              class="nxg-mobile-org-level"
            >
    
              <div
                class="
                  nxg-mobile-org-level-title
                "
              >
                지사
    
                <span
                  class="
                    nxg-mobile-section-count
                  "
                >
                  ${branches.length}명
                </span>
              </div>
    
              ${
                branches.length
                  ? branches
                      .map(
                        (user: any) => {
    
                          const summary =
                            getOrgSummary(
                              user
                            )
    
    
                          const agencyCount =
                            adminUsers
                              .filter(
                                (agency: any) =>
                                  agency.role ===
                                    'AGENCY' &&
                                  Number(
                                    agency
                                      .parent_admin_id
                                  ) ===
                                  Number(
                                    user.id
                                  )
                              )
                              .length
    
    
                          const branchAgencyIds =
                            adminUsers
                              .filter(
                                (agency: any) =>
                                  agency.role ===
                                    'AGENCY' &&
                                  Number(
                                    agency
                                      .parent_admin_id
                                  ) ===
                                  Number(
                                    user.id
                                  )
                              )
                              .map(
                                (agency: any) =>
                                  Number(
                                    agency.id
                                  )
                              )
    
    
                          const managerCount =
                            adminUsers
                              .filter(
                                (manager: any) =>
                                  manager.role ===
                                    'MANAGER' &&
                                  (
                                    Number(
                                      manager
                                        .parent_admin_id
                                    ) ===
                                      Number(
                                        user.id
                                      ) ||
    
                                    branchAgencyIds.includes(
                                      Number(
                                        manager
                                          .parent_admin_id
                                      )
                                    )
                                  )
                              )
                              .length
    
    
                          const merchantCount =
                            visibleMerchants
                              .filter(
                                (merchant: any) =>
                                  Number(
                                    merchant
                                      .branch_admin_id
                                  ) ===
                                  Number(
                                    user.id
                                  )
                              )
                              .length
    
    
                          return `
                            <div
                              class="
                                nxg-mobile-org-card
                              "
                            >
    
                              <strong>
                                🏢 ${
                                  escapeHtml(
                                    user
                                      .company_name ||
                                    user
                                      .admin_name ||
                                    '-'
                                  )
                                }
                              </strong>
    
                              <div>
                                대리점
                                ${agencyCount}개
                              </div>
    
                              <div>
                                담당자
                                ${managerCount}명
                              </div>
    
                              <div>
                                가맹점
                                ${merchantCount}개
                              </div>
    
                              <div
                                style="
                                  margin-top:10px;
                                  color:#111827;
                                  font-weight:800;
                                "
                              >
                                총매출
                                ${
                                  summary
                                    .totalSales
                                    .toLocaleString()
                                }원
                              </div>
    
                              <div
                                style="
                                  margin-top:5px;
                                  color:#174981;
                                  font-size:16px;
                                  font-weight:900;
                                "
                              >
                                수수료
                                ${
                                  summary
                                    .commissionAmount
                                    .toLocaleString()
                                }원
                              </div>
    
                            </div>
                          `
    
                        }
                      )
                      .join('')
                  : `
                      <div
                        class="nxg-mobile-empty"
                      >
                        표시할 지사가 없습니다.
                      </div>
                    `
              }
    
            </section>
    
    
            <section
              class="nxg-mobile-org-level"
            >
    
              <div
                class="
                  nxg-mobile-org-level-title
                "
              >
                대리점
    
                <span
                  class="
                    nxg-mobile-section-count
                  "
                >
                  ${agencies.length}명
                </span>
              </div>
    
              ${
                agencies.length
                  ? agencies
                      .map(
                        (user: any) => {
    
                          const summary =
                            getOrgSummary(
                              user
                            )
    
    
                          const agencyManagers =
                            adminUsers.filter(
                              (manager: any) =>
                                manager.role ===
                                  'MANAGER' &&
                                Number(
                                  manager
                                    .parent_admin_id
                                ) ===
                                Number(
                                  user.id
                                )
                            )
    
    
                          const managerIds =
                            agencyManagers.map(
                              (manager: any) =>
                                Number(
                                  manager.id
                                )
                            )
    
    
                          const merchantCount =
                            visibleMerchants
                              .filter(
                                (merchant: any) =>
                                  Number(
                                    merchant
                                      .agency_admin_id
                                  ) ===
                                    Number(
                                      user.id
                                    ) ||
    
                                  managerIds.includes(
                                    Number(
                                      merchant
                                        .manager_admin_id
                                    )
                                  )
                              )
                              .length
    
    
                          return `
                            <div
                              class="
                                nxg-mobile-org-card
                              "
                            >
    
                              <strong>
                                🤝 ${
                                  escapeHtml(
                                    user
                                      .company_name ||
                                    user
                                      .admin_name ||
                                    '-'
                                  )
                                }
                              </strong>
    
                              <div>
                                담당자
                                ${
                                  agencyManagers
                                    .length
                                }명
                              </div>
    
                              <div>
                                가맹점
                                ${merchantCount}개
                              </div>
    
                              <div
                                style="
                                  margin-top:10px;
                                  color:#111827;
                                  font-weight:800;
                                "
                              >
                                총매출
                                ${
                                  summary
                                    .totalSales
                                    .toLocaleString()
                                }원
                              </div>
    
                              <div
                                style="
                                  margin-top:5px;
                                  color:#174981;
                                  font-size:16px;
                                  font-weight:900;
                                "
                              >
                                수수료
                                ${
                                  summary
                                    .commissionAmount
                                    .toLocaleString()
                                }원
                              </div>
    
                            </div>
                          `
    
                        }
                      )
                      .join('')
                  : `
                      <div
                        class="nxg-mobile-empty"
                      >
                        표시할 대리점이 없습니다.
                      </div>
                    `
              }
    
            </section>
    
    
            <section
              class="nxg-mobile-org-level"
            >
    
              <div
                class="
                  nxg-mobile-org-level-title
                "
              >
                담당자
    
                <span
                  class="
                    nxg-mobile-section-count
                  "
                >
                  ${managers.length}명
                </span>
              </div>
    
              ${
                managers.length
                  ? managers
                      .map(
                        (user: any) => {
    
                          const summary =
                            getOrgSummary(
                              user
                            )
    
    
                          const merchantCount =
                            visibleMerchants
                              .filter(
                                (
                                  merchant:
                                  any
                                ) =>
                                  Number(
                                    merchant
                                      .manager_admin_id
                                  ) ===
                                  Number(
                                    user.id
                                  )
                              )
                              .length
    
    
                          return `
                            <div
                              class="
                                nxg-mobile-org-card
                              "
                            >
    
                              <strong>
                                👤 ${
                                  escapeHtml(
                                    user
                                      .admin_name ||
                                    '-'
                                  )
                                }
                              </strong>
    
                              <div>
                                ${
                                  escapeHtml(
                                    user.login_id ||
                                    '-'
                                  )
                                }
                              </div>
    
                              <div>
                                가맹점
                                ${merchantCount}개
                              </div>
    
                              <div
                                style="
                                  margin-top:10px;
                                  color:#111827;
                                  font-weight:800;
                                "
                              >
                                총매출
                                ${
                                  summary
                                    .totalSales
                                    .toLocaleString()
                                }원
                              </div>
    
                              <div
                                style="
                                  margin-top:5px;
                                  color:#174981;
                                  font-size:16px;
                                  font-weight:900;
                                "
                              >
                                수수료
                                ${
                                  summary
                                    .commissionAmount
                                    .toLocaleString()
                                }원
                              </div>
    
                            </div>
                          `
    
                        }
                      )
                      .join('')
                  : `
                      <div
                        class="nxg-mobile-empty"
                      >
                        표시할 담당자가 없습니다.
                      </div>
                    `
              }
    
            </section>
          `
    
        if ((adminRole === 'BRANCH' || adminRole === 'AGENCY') && currentAdminDbId > 0) {
          content.querySelector<HTMLButtonElement>('#nxg-mobile-org-create')
            ?.addEventListener('click', () => {
              const dialog = document.createElement('dialog')
              dialog.style.cssText =
                'width:min(94vw,440px);max-height:85vh;overflow:auto;' +
                'padding:20px;border:1px solid #ccd6e2;border-radius:12px;' +
                'background:white;color:#222'

              dialog.innerHTML =                 '<form id="nxg-org-create-form" style="display:flex;flex-direction:column;gap:12px">' +
                '<strong style="font-size:20px">조직 등록</strong>' +
                '<label>등록 구분<select id="nxg-org-role" style="display:block;width:100%;padding:10px">' +
                (adminRole === 'BRANCH'
                  ? '<option value="AGENCY">대리점</option><option value="MANAGER">담당자</option>'
                  : '<option value="MANAGER">담당자</option>') +
                '</select></label>' +
                '<label>상위조직<select id="nxg-org-parent" style="display:block;width:100%;padding:10px"></select></label>' +
                '<label>이름<input id="nxg-org-name" maxlength="80" required style="display:block;width:100%;padding:10px;box-sizing:border-box"></label>' +
                '<label>회사명(선택)<input id="nxg-org-company" maxlength="100" style="display:block;width:100%;padding:10px;box-sizing:border-box"></label>' +
                '<label>로그인 비밀번호<input id="nxg-org-password" type="password" autocomplete="new-password" minlength="8" required style="display:block;width:100%;padding:10px;box-sizing:border-box"></label>' +
                '<div style="display:flex;gap:10px;justify-content:flex-end">' +
                '<button id="nxg-org-cancel" type="button" style="padding:10px">취소</button>' +
                '<button id="nxg-org-submit" type="submit" style="padding:10px;background:#174981;color:white;border:0;border-radius:8px">등록</button>' +
                '</div></form>'

              document.body.appendChild(dialog)
              const role = dialog.querySelector<HTMLSelectElement>('#nxg-org-role')!
              const parent = dialog.querySelector<HTMLSelectElement>('#nxg-org-parent')!
              const form = dialog.querySelector<HTMLFormElement>('#nxg-org-create-form')!
              const submit = dialog.querySelector<HTMLButtonElement>('#nxg-org-submit')!

              const fillParents = () => {
                parent.replaceChildren()
                const available = [currentAdmin, ...(
                  adminRole === 'BRANCH' && role.value === 'MANAGER'
                    ? visibleAdmins.filter((u: any) =>
                        u.role === 'AGENCY' &&
                        Number(u.parent_admin_id) === currentAdminDbId)
                    : []
                )]
                available.forEach((user: any) => {
                  if (!user) return
                  const option = document.createElement('option')
                  option.value = String(user.id)
                  option.textContent = roleText(String(user.role)) + ' - ' +
                    String(user.company_name || user.admin_name || user.login_id || '')
                  parent.appendChild(option)
                })
              }
              role.addEventListener('change', fillParents)
              fillParents()
              dialog.querySelector('#nxg-org-cancel')?.addEventListener('click', () => dialog.close())
              dialog.addEventListener('close', () => dialog.remove(), { once: true })

              form.addEventListener('submit', async (event) => {
                event.preventDefault()
                const adminName = dialog.querySelector<HTMLInputElement>('#nxg-org-name')!.value.trim()
                const password = dialog.querySelector<HTMLInputElement>('#nxg-org-password')!.value
                if (!adminName || password.length < 8 || !Number(parent.value)) {
                  alert('이름, 비밀번호(8자리 이상), 상위조직을 확인해주세요.')
                  return
                }
                submit.disabled = true
                try {
                  const response = await fetch('/api/admin-user-create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                      role: role.value,
                      admin_name: adminName,
                      company_name: dialog.querySelector<HTMLInputElement>('#nxg-org-company')!.value.trim(),
                      password,
                      parent_admin_id: Number(parent.value)
                    })
                  })
                  const result = await response.json()
                  if (!response.ok || !result?.success) {
                    throw new Error(result?.message || '조직 등록에 실패했습니다.')
                  }
                  dialog.close()
                  alert('조직 등록 완료\n새 로그인 ID: ' + result.login_id)
                  // Refresh the list only after an actual registration, not on ordinary page views.
                  try {
                    const userResponse = await fetch('/api/admin-user-list', {
                      credentials: 'include', cache: 'no-store'
                    })
                    const userResult = await userResponse.json()
                    if (userResponse.ok && userResult?.success) {
                      adminUsers = userResult.users || []
                      await renderOrganizationPage()
                    }
                  } catch (refreshError) {
                    console.warn('조직 목록 새로고침 실패:', refreshError)
                  }
                } catch (error) {
                  alert(error instanceof Error ? error.message : '조직 등록 중 오류가 발생했습니다.')
                } finally {
                  submit.disabled = false
                }
              })

              dialog.showModal()
            })
        }

      }
  
  
    const selectPage =
      async (
        page:
          'merchant' |
          'payment' |
          'organization'
      ) => {
  
        document
          .querySelectorAll(
            '.nxg-mobile-admin-tab'
          )
          .forEach(
            (tab) =>
              tab.classList.remove(
                'active'
              )
          )
  
  
        document
          .querySelector(
            '[data-mobile-admin-page="' +
            page +
            '"]'
          )
          ?.classList.add(
            'active'
          )
  
  
        sessionStorage.setItem(
          'mobile_admin_page',
          page
        )
  
  
        if (
          page ===
          'merchant'
        ) {
  
          await renderMerchantPage()
          return
  
        }
  
  
        if (
          page ===
          'payment'
        ) {
  
          await renderPaymentPage()
          return
  
        }
  
  
        if (
          page ===
          'organization'
        ) {
  
          await renderOrganizationPage()
  
        }
  
      }
  
  
    document
      .querySelectorAll<HTMLElement>(
        '.nxg-mobile-admin-tab'
      )
      .forEach(
        (tab) => {
  
          tab.addEventListener(
            'click',
            () => {
  
              if (tab.dataset.mobileAdminPage === 'event') {
                if (adminRole === 'MASTER') location.href = '/api/nxg-event-admin?view=page'
                return
              }
              const page =
                tab.dataset
                  .mobileAdminPage as
                    'merchant' |
                    'payment' |
                    'organization'
  
  
              mobileAdminNavigate(normalizeMobilePage(page))
  
            }
          )
  
        }
      )
  
  
    let mobileAdminLastView = ''

    mobileAdminHandleHistory = (state: any) => {
      if (!mobileAdminBackActive()) return
      if (!isMobileAdminState(state)) return

      const page = normalizeMobilePage(state.page)
      const detailId = Number(state.detailId || 0)
      const viewKey = page + ':' + detailId

      if (viewKey === mobileAdminLastView) return
      mobileAdminLastView = viewKey

      void selectPage(page).then(() => {
        if (!mobileAdminBackActive()) return
        if (mobileAdminLastView !== viewKey) return

        if (page === 'merchant' && detailId > 0) {
          const merchant = getVisibleMerchants().find(
            (item: any) => Number(item.id) === detailId
          )

          if (merchant) renderMerchantDetail(merchant)
        }
      })
    }

    mobileAdminHandleHistory(history.state)

  }