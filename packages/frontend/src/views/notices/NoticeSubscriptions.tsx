import * as S from "@effect/schema/Schema";
import {
  AppId,
  NoticeSubscription,
  ReceivedNotice,
  RegistrationId,
  getNoticeSubscriptions,
  getReceivedNotices,
  match,
} from "@yaltt/model";
import { fetchFromEndpoint } from "endpoint-ts-fetch";
import { Effect, Option, pipe } from "effect";
import * as React from "react";
import { withParsedParams } from "../../lib/api/WithParsedParams";
import { useRemoteState } from "../../lib/remote/useRemoteState";
import { Pre } from "../../lib/ui/Pre";
import { NoticeDetails } from "./NoticeDetails";

const fetchSubscriptionsAndNotices = (
  appId: AppId,
  registrationId: RegistrationId
) =>
  Effect.all({
    subscriptions: fetchFromEndpoint(getNoticeSubscriptions)({
      appId,
      registrationId,
    }),
    notices: fetchFromEndpoint(getReceivedNotices)({ appId, registrationId }),
  });

const noticeTypeOf = (notice: ReceivedNotice) =>
  Option.getOrUndefined(notice.notice_type);

type SubscriptionCardProps = {
  subscription: NoticeSubscription;
  notices: ReadonlyArray<ReceivedNotice>;
};

const SubscriptionCard = ({ subscription, notices }: SubscriptionCardProps) => (
  <div className="border border-neutral rounded p-4">
    <h2 className="text-xl">{subscription.notice_type}</h2>
    <dl className="my-2 text-sm">
      <dt className="font-semibold">Deployment</dt>
      <dd className="mb-1 break-all">{subscription.deployment_id}</dd>
      <dt className="font-semibold">Handler</dt>
      <dd className="mb-1 break-all">{subscription.handler}</dd>
      <dt className="font-semibold">Subscribed</dt>
      <dd>{subscription.created.toLocaleString()}</dd>
    </dl>
    <h3 className="font-semibold mt-3 mb-2">Notices ({notices.length})</h3>
    {notices.length === 0 ? (
      <p>No notices received on this channel yet.</p>
    ) : (
      <div className="flex flex-col gap-2">
        {notices.map((notice) => (
          <NoticeDetails key={notice.id} notice={notice} />
        ))}
      </div>
    )}
  </div>
);

type NoticeSubscriptionsProps = {
  appId: AppId;
  registrationId: RegistrationId;
};

const NoticeSubscriptions = ({
  appId,
  registrationId,
}: NoticeSubscriptionsProps) => {
  const data = useRemoteState(fetchSubscriptionsAndNotices);
  const refresh = () => data.fetch(appId, registrationId);

  React.useEffect(refresh, [appId, registrationId]);

  return (
    <div className="p-4 max-w-4xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <h1 className="text-2xl">Notice Subscriptions</h1>
        <button
          className="btn btn-neutral btn-sm"
          disabled={data.data._tag === "loading"}
          onClick={refresh}
        >
          Refresh
        </button>
      </div>
      {pipe(
        data.data,
        match({
          initial: () => <></>,
          loading: () => <span className="loading loading-dots loading-xs" />,
          error: (e) => <Pre>{JSON.stringify(e.error, null, 2)}</Pre>,
          loaded: ({ value: { subscriptions, notices } }) => {
            const subscribedTypes = new Set(
              subscriptions.map((s) => s.notice_type)
            );
            const unmatched = notices.filter(
              (n) => !subscribedTypes.has(noticeTypeOf(n) ?? "")
            );
            return (
              <div className="flex flex-col gap-4">
                {subscriptions.length === 0 ? (
                  <p>
                    No subscriptions yet. Subscribe from a launch of this tool.
                  </p>
                ) : (
                  subscriptions.map((subscription) => (
                    <SubscriptionCard
                      key={subscription.id}
                      subscription={subscription}
                      notices={notices.filter(
                        (n) => noticeTypeOf(n) === subscription.notice_type
                      )}
                    />
                  ))
                )}
                {unmatched.length > 0 ? (
                  <div className="border border-neutral rounded p-4">
                    <h2 className="text-xl">Other notices</h2>
                    <p className="text-sm mb-2">
                      Received on channels without a current subscription.
                    </p>
                    <div className="flex flex-col gap-2">
                      {unmatched.map((notice) => (
                        <NoticeDetails key={notice.id} notice={notice} />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          },
        })
      )}
    </div>
  );
};

export const NoticeSubscriptionsWrapper = () =>
  withParsedParams({
    appId: S.compose(S.NumberFromString, AppId),
    registrationId: S.compose(S.NumberFromString, RegistrationId),
  })(({ params }) => (
    <NoticeSubscriptions
      appId={params.appId}
      registrationId={params.registrationId}
    />
  ));
