package com.ezkey.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AdminRpcClientTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Test
  void workflowErrorsKeepTheirStatusCodeAndMessage() {
    AdminException e = AdminRpcClient.toException(409,
        "{\"code\":\"PT409\",\"message\":\"Didit has not approved this identity check yet.\","
            + "\"hint\":\"DIDIT_NOT_APPROVED\",\"details\":null}", MAPPER);
    assertThat(e.getStatus()).isEqualTo(409);
    assertThat(e.getCode()).isEqualTo("DIDIT_NOT_APPROVED");
    assertThat(e.getMessage()).isEqualTo("Didit has not approved this identity check yet.");

    AdminException noHint = AdminRpcClient.toException(403,
        "{\"code\":\"PT403\",\"message\":\"Not allowed.\"}", MAPPER);
    assertThat(noHint.getCode()).isEqualTo("FORBIDDEN");
  }

  @Test
  void databaseInternalsAreNotPassedThrough() {
    AdminException constraint = AdminRpcClient.toException(400,
        "{\"code\":\"23514\",\"message\":\"new row for relation \\\"orders\\\" violates check\"}", MAPPER);
    assertThat(constraint.getStatus()).isEqualTo(400);
    assertThat(constraint.getMessage()).doesNotContain("orders");

    AdminException unknown = AdminRpcClient.toException(500, "not json", MAPPER);
    assertThat(unknown.getStatus()).isEqualTo(502);
  }

  @Test
  void expiredTokensAndMissingMigrationAreRecognised() {
    assertThat(AdminRpcClient.toException(401, "{\"code\":\"PGRST301\",\"message\":\"JWT expired\"}", MAPPER)
        .getStatus()).isEqualTo(401);
    AdminException missing = AdminRpcClient.toException(404,
        "{\"code\":\"PGRST202\",\"message\":\"Could not find the function public.admin_me\"}", MAPPER);
    assertThat(missing.getStatus()).isEqualTo(503);
    assertThat(missing.getCode()).isEqualTo("NOT_MIGRATED");
  }

  @Test
  void argsKeepNullsSoOptionalParametersAreSent() {
    Map<String, Object> args = AdminApiController.args("p_id", "x", "p_note", null);
    assertThat(args).containsEntry("p_id", "x").containsKey("p_note");
    assertThat(args.get("p_note")).isNull();
  }
}
