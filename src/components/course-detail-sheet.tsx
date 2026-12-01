import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useSession } from "@/auth/context";
import { api, ApiError } from "@/lib/api";
import { analytics, type FinishSignIn } from "@/lib/analytics";
import { signInWindowState, timeLabel } from "@/lib/dates";
import type { Course, Schedule } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { CourseStatus } from "@/components/course-status";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Sheet } from "@/components/ui/sheet";
import {
  AuthorizationPrompt,
  Failure,
  LoadingRows,
  Message,
} from "@/components/feedback";
import { scheduleKey, type useAuthorization } from "@/lib/iclass";

function isSignResultUnknown(error: unknown) {
  return !(error instanceof ApiError) || error.reason === "SIGN_RESULT_UNKNOWN";
}

type SignInAttempt = { course: Course; finish: FinishSignIn | undefined };

export function CourseDetailSheet({ date, id, authorization, onClose, returnFocusTo }: {
  date: string;
  id: string;
  authorization: ReturnType<typeof useAuthorization>;
  onClose: () => void;
  returnFocusTo: HTMLButtonElement;
}) {
  const { manager, profile } = useSession();
  const client = useQueryClient();
  const [confirmation, setConfirmation] = useState<SignInAttempt | null>(null);
  const key = scheduleKey(profile!.id, date);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api<Schedule>(`/v1/iclass/course-schedules?date=${date}`, manager, {
        signal,
      }),
    enabled: authorization.isSuccess && authorization.data.authorized && !authorization.isFetching,
    staleTime: 0,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: async ({ course, finish, confirmation }: SignInAttempt & {
      confirmation: "accepted" | "not_required";
    }) => {
      const startedAt = performance.now();
      const report = (outcome: "success" | "already_signed" | "failure" | "unknown") =>
        finish?.({ outcome, confirmation, duration_ms: Math.round(performance.now() - startedAt) });
      try {
        const result = await api<{ alreadySigned: boolean }>("/v1/iclass/sign-ins", manager, {
          method: "POST",
          body: JSON.stringify({
            date,
            courseScheduleId: course.courseScheduleId,
          }),
        });
        report(result.alreadySigned ? "already_signed" : "success");
        return result;
      } catch (error) {
        report(isSignResultUnknown(error) ? "unknown" : "failure");
        throw error;
      }
    },
    retry: false,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const course = query.data?.items.find((item) => item.courseScheduleId === id);
  const signInCourse = course ?? mutation.variables?.course;
  const requestSignIn = () => {
    if (!signInCourse) return;
    const windowState = signInWindowState(signInCourse, Date.now());
    const attempt = { course: signInCourse, finish: analytics?.requestSignIn(windowState) };
    if (windowState === "inside") {
      mutation.mutate({ ...attempt, confirmation: "not_required" });
    } else {
      setConfirmation(attempt);
    }
  };
  const renderSheet = (content: ReactNode, actions?: ReactNode) => (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={mutation.variables?.course.courseName ?? course?.courseName ?? "课程详情"}
      titleAside={mutation.isIdle && course && <CourseStatus course={course} variant="detail" />}
      className="course-sheet"
      closeLabel="关闭课程详情"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (returnFocusTo.isConnected) returnFocusTo.focus({ preventScroll: true });
      }}
    >
      <div className="course-sheet-body">{content}</div>
      {actions && <div className="course-sheet-actions">{actions}</div>}
      <ConfirmDialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (open || !confirmation) return;
          confirmation.finish?.({
            outcome: "cancelled", confirmation: "declined", cancel_reason: "user_declined", duration_ms: 0,
          });
          setConfirmation(null);
        }}
        title="当前不在签到时间内"
        description={confirmation
          ? `建议在课前 5 分钟至下课前签到。\n本节课程：${date} ${timeLabel(confirmation.course.classBeginTime)}–${timeLabel(confirmation.course.classEndTime)}（北京时间）`
          : ""}
        action="仍要签到"
        onConfirm={() => {
          if (!confirmation) return;
          setConfirmation(null);
          mutation.mutate({ ...confirmation, confirmation: "accepted" });
        }}
      />
    </Sheet>
  );
  if (mutation.isPending)
    return renderSheet(
      <Message
        className="course-sign-message"
        title="正在签到…"
        icon={
          <span aria-hidden="true" className="block motion-safe:animate-spin">
            <LoaderCircle size={32} />
          </span>
        }
      />,
    );
  if (mutation.isSuccess)
    return renderSheet(
      <Message
        className="course-sign-message"
        title={mutation.data.alreadySigned ? "该课程已签到" : "签到成功"}
        icon={<CircleCheck size={32} aria-hidden="true" className="text-[var(--green-11)]" />}
      />,
      <Button className="w-full" onClick={onClose}>关闭</Button>,
    );
  if (mutation.isError) {
    const resultUnknown = isSignResultUnknown(mutation.error);
    return renderSheet(
      <Message
        className="course-sign-message"
        title={resultUnknown ? "签到结果未确认" : "签到失败"}
        description={resultUnknown ? "请刷新课表查看签到状态。" : mutation.error.message}
        icon={<CircleAlert size={32} aria-hidden="true" className="text-[var(--amber-11)]" />}
      />,
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={requestSignIn}>重试</Button>
        <Button onClick={onClose}>关闭</Button>
      </div>,
    );
  }
  if (
    authorization.isPending ||
    (authorization.data?.authorized && query.isPending)
  )
    return renderSheet(<LoadingRows />);
  if (authorization.error)
    return renderSheet(
      <Failure
        error={authorization.error}
        retry={() => {
          void authorization.refetch();
        }}
      />
    );
  if (!authorization.data?.authorized)
    return renderSheet(
      <AuthorizationPrompt
        refresh={() => {
          void authorization.refetch();
        }}
      />
    );
  if (query.error)
    return renderSheet(
      <Failure
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
    );
  if (!course)
    return renderSheet(
      <Message
        title="课程不存在"
        description="该课程可能已调整，请返回课表查看。"
      >
        <Button onClick={onClose}>返回课表</Button>
      </Message>
    );
  const signed = course.signStatus === 1;
  return renderSheet(
    <dl className="detail-fields">
      <div>
        <dt>时间</dt>
        <dd>
          {date} {timeLabel(course.classBeginTime)}–{timeLabel(course.classEndTime)}
        </dd>
      </div>
      <div>
        <dt>任课教师</dt>
        <dd>{course.teacherName.join("、") || "未提供"}</dd>
      </div>
      <div>
        <dt>上课地点</dt>
        <dd>{course.classroomName.join("、") || "未提供"}</dd>
      </div>
      {course.courseNum && (
        <div>
          <dt>课程编号</dt>
          <dd>{course.courseNum}</dd>
        </div>
      )}
    </dl>,
    !signed && (
      <Button
        className="w-full"
        data-analytics-id="sign-in"
        disabled={query.isFetching}
        onClick={requestSignIn}
      >
        立即签到
      </Button>
    ),
  );
}
