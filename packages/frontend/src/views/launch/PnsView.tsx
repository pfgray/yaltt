import { Option, pipe } from "effect";
import { extractDeploymentIdClaim } from "lti-model";
import { Launch } from "@yaltt/model/src/registration/Launch";
import { LaunchCollapsible } from "./LaunchCollapsible";
import { fetchBodyFromEndpoint, fetchFromEndpoint } from "endpoint-ts-fetch";
import {
  AppId,
  NoticeTypes,
  RegistrationId,
  getReceivedNotices,
  match,
  setNoticeHandler,
} from "@yaltt/model";
import * as F from "../../lib/forms/form";
import { provideRequestService } from "../../lib/api/requestServiceImpl";
import { renderManagedForm } from "../../lib/forms/renderManagedForm";
import { useRemoteState } from "../../lib/remote/useRemoteState";
import { Pre } from "../../lib/ui/Pre";
import { NoticeDetails } from "../notices/NoticeDetails";
import React from "react";
import { Link } from "react-router-dom";

type PnsViewProps = {
  launch: Launch;
};

const sendNoticeHandler = fetchBodyFromEndpoint(setNoticeHandler);

const noticeHandlerActions = ["Subscribe", "Unsubscribe"] as const;

export const pnsForm = (
  appId: AppId,
  registrationId: RegistrationId,
  deploymentId: string
) =>
  F.mkForm({
    noticeType: F.select(
      "Notice Type",
      Object.values(NoticeTypes),
      NoticeTypes.ContextCopy
    ),
    action: F.select("Action", noticeHandlerActions, "Subscribe"),
  })((fields) =>
    pipe(
      sendNoticeHandler({ appId, registrationId })({
        deploymentId,
        noticeType: fields.noticeType,
        subscribe: fields.action === "Subscribe",
      }),
      provideRequestService
    )
  );

type PnsFormProps = {
  appId: AppId;
  registrationId: RegistrationId;
  deploymentId: string;
};

const PnsForm = (props: PnsFormProps) => {
  const entityForm = React.useMemo(
    () => pnsForm(props.appId, props.registrationId, props.deploymentId),
    [props.appId, props.registrationId, props.deploymentId]
  );
  return renderManagedForm(entityForm, ({ submitForm }) => (
    <div className="modal-action">
      <button
        className="btn btn-primary"
        onClick={(e) => {
          e.preventDefault();
          submitForm();
        }}
      >
        Update Notice Handler
      </button>
    </div>
  ));
};

const fetchReceivedNotices = (appId: AppId, registrationId: RegistrationId) =>
  fetchFromEndpoint(getReceivedNotices)({ appId, registrationId });

type ReceivedNoticesProps = {
  appId: AppId;
  registrationId: RegistrationId;
};

const ReceivedNotices = ({ appId, registrationId }: ReceivedNoticesProps) => {
  const notices = useRemoteState(fetchReceivedNotices);
  const refresh = () => notices.fetch(appId, registrationId);

  React.useEffect(refresh, [appId, registrationId]);

  return (
    <div>
      <div className="flex items-center gap-2 mt-3 mb-2">
        <h2 className="text-xl">Received Notices</h2>
        <button
          className="btn btn-neutral btn-sm"
          disabled={notices.data._tag === "loading"}
          onClick={refresh}
        >
          Refresh
        </button>
      </div>
      {pipe(
        notices.data,
        match({
          initial: () => <></>,
          loading: () => <span className="loading loading-dots loading-xs" />,
          error: (e) => <Pre>{JSON.stringify(e.error, null, 2)}</Pre>,
          loaded: ({ value }) =>
            value.length === 0 ? (
              <p>No notices received yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {value.map((notice) => (
                  <NoticeDetails key={notice.id} notice={notice} />
                ))}
              </div>
            ),
        })
      )}
    </div>
  );
};

export const PnsView = ({ launch }: PnsViewProps) =>
  pipe(
    extractDeploymentIdClaim(launch.id_token),
    Option.map((deploymentId) => (
      <LaunchCollapsible title="Platform Notification Service">
        <PnsForm
          appId={launch.app.id}
          registrationId={launch.registration.id}
          deploymentId={deploymentId}
        />
        <Link
          to={`/apps/${launch.app.id}/registrations/${launch.registration.id}/subscriptions`}
          className="text-blue-600 hover:text-blue-800 underline"
        >
          View subscriptions
        </Link>
        <ReceivedNotices
          appId={launch.app.id}
          registrationId={launch.registration.id}
        />
      </LaunchCollapsible>
    )),
    Option.getOrNull
  );
