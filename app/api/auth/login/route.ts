import { NextResponse } from "next/server";
import { getGistData } from "@/lib/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const identity = body.identity?.trim().toLowerCase().replace(/^@/, "");
    const pass = body.password?.trim();

    if (!identity || !pass) {
      return NextResponse.json(
        { success: false, error: "Vui lòng nhập đầy đủ tên đăng nhập/email và mật khẩu!" },
        { status: 400 }
      );
    }

    // 1. Query live Cloud Database (raw_url truncation-proof & cache-coalesced)
    const { users } = await getGistData();

    // 2. Locate all accounts matching email or username (in case of historical alias records)
    const matchedUsers = users.filter((u: any) => {
      if (!u) return false;
      const emailMatch = u.email?.trim().toLowerCase() === identity;
      const usernameMatch = u.username?.trim().toLowerCase().replace(/^@/, "") === identity;
      return emailMatch || usernameMatch;
    });

    if (matchedUsers.length === 0) {
      return NextResponse.json({
        success: false,
        error: "Tài khoản không tồn tại trên hệ thống! Vui lòng kiểm tra lại email/tên đăng nhập hoặc tạo tài khoản mới.",
      });
    }

    // 3. Verify password against any matching record (or demo account '123' / 'demo')
    const validUser = matchedUsers.find(
      (u: any) =>
        u.password?.trim() === pass ||
        (u.isDemo && (pass === "123" || pass === "demo"))
    );

    if (!validUser) {
      return NextResponse.json({
        success: false,
        error: "Mật khẩu không chính xác! Vui lòng thử lại hoặc sử dụng tính năng Quên Mật Khẩu.",
      });
    }

    // Consolidate stats across any duplicate historical records
    const primaryUser =
      matchedUsers.find((u: any) => u.id === "user_tuan_le_primary") || validUser;

    const consolidatedUser = {
      ...primaryUser,
      password: validUser.password,
      totalQuestionsAnswered: Math.max(
        ...matchedUsers.map((u: any) => u.totalQuestionsAnswered || 0)
      ),
      totalCorrectAnswers: Math.max(
        ...matchedUsers.map((u: any) => u.totalCorrectAnswers || 0)
      ),
      streakCount: Math.max(
        ...matchedUsers.map((u: any) => u.streakCount || 1)
      ),
    };

    return NextResponse.json({
      success: true,
      user: consolidatedUser,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: "Lỗi xác thực máy chủ: " + (err.message || "Không rõ nguyên nhân") },
      { status: 500 }
    );
  }
}
