import { CustomerStatsDashboard } from "@/components/customer/CustomerStatsDashboard";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { buyerStatsPrompts } from "@/lib/role-stats-ai";

export default function MeStatsPage() {
  return (
    <>
      <CustomerStatsDashboard />
      <div className="bg-[#FAFAFA] pb-16">
        <div className="mx-auto -mt-8 max-w-[1440px] px-6 lg:px-16">
          <RoleStatsAiGate
            endpoint="/consult/buyer"
            title="Phân tích chi tiêu bằng AI"
            detail="Chỉ dùng đơn hàng, thanh toán, hoàn cọc, coupon và hoạt động thành viên của tài khoản này."
            prompts={buyerStatsPrompts()}
          />
        </div>
      </div>
    </>
  );
}
