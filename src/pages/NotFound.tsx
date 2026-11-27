import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div dir="rtl" className="flex min-h-screen items-center justify-center bg-[#F5F6F1] p-6 text-[#141714] antialiased">
      <div className="w-full max-w-md rounded-3xl border border-[#E5E7DF] bg-white p-8 text-center shadow-[0_18px_50px_rgba(20,23,20,0.06)]">
        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141714] text-[#96D43B] shadow-xs">
          <BrandLogo compact iconClassName="w-6 h-6 text-[#82BD2F]" />
        </div>
        <span className="inline-flex items-center rounded-full bg-[#EDF7DC] border border-[#CBE59E] px-3 py-0.5 text-xs font-extrabold text-[#3F6610] tabular-nums">
          404
        </span>
        <h1 className="mt-3 text-lg font-extrabold text-[#141714]">عذرًا، الصفحة غير موجودة</h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#5C635A]">
          الرابط الذي حاولت فتحه غير متاح أو تم نقله إلى مسار آخر داخل النظام.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-[42px] items-center justify-center gap-2 rounded-full bg-[#82BD2F] px-6 text-sm font-bold text-white shadow-[0_6px_18px_rgba(130,189,47,0.28)] transition-all hover:bg-[#6FA524] active:scale-[0.98]"
        >
          <span>العودة إلى لوحة التحكم</span>
          <ArrowLeft className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
