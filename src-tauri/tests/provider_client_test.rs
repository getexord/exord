use exord_lib::provider::client::{
    complete_prompt_with_provider_failover, FailoverProviderTarget, PoolKey, ProviderClient,
    ProviderConfig,
};
use exord_lib::provider::error::ProviderError;
use exord_lib::provider::types::ChatMessage;
use std::time::Duration;
use wiremock::matchers::{body_partial_json, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn mock_openai_response(content: &str) -> serde_json::Value {
    serde_json::json!({
        "id": "chatcmpl-test",
        "object": "chat.completion",
        "created": 1700000000,
        "model": "test-model",
        "choices": [
            {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": content
                },
                "finish_reason": "stop"
            }
        ]
    })
}

const VALID_SHARPEN_JSON: &str = r#"{
    "detected_language": "en",
    "input_kind": "prompt",
    "task_type": "bugfix",
    "complexity": "small",
    "intervention": "light",
    "already_good": false,
    "recommended_variant": "balanced",
    "candidates": [
        { "id": "balanced", "prompt": "Fix null pointer in auth module" }
    ],
    "files_referenced": ["src/auth.ts"],
    "assumptions": [],
    "unverified": [],
    "risk_flags": [],
    "notes": "Clear bugfix"
}"#;

#[tokio::test]
async fn test_successful_completion() {
    let mock_server = MockServer::start().await;

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer test-api-key"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "test-api-key")
        .await
        .expect("Prompt completion failed");

    assert_eq!(res.detected_language, "en");
    assert_eq!(res.candidates.len(), 1);
    assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
}

#[tokio::test]
async fn test_markdown_wrapped_response() {
    let mock_server = MockServer::start().await;
    let wrapped = format!("Here is the output:\n```json\n{}\n```\nDone!", VALID_SHARPEN_JSON);

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(&wrapped)))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "test-key")
        .await
        .expect("Extraction from markdown failed");

    assert_eq!(res.detected_language, "en");
    assert_eq!(res.candidates[0].id, "balanced");
}

#[tokio::test]
async fn test_rate_limit_retry_success() {
    let mock_server = MockServer::start().await;

    // First call returns 429, second returns 200
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(429))
        .up_to_n_times(1)
        .mount(&mock_server)
        .await;

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "test-key")
        .await
        .expect("Retry after 429 should succeed");

    assert_eq!(res.detected_language, "en");
}

#[tokio::test]
async fn test_fallback_model_on_persistent_429() {
    let mock_server = MockServer::start().await;

    // Primary model always returns 429
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(wiremock::matchers::body_string_contains("primary-model"))
        .respond_with(ResponseTemplate::new(429))
        .mount(&mock_server)
        .await;

    // Fallback model returns 200
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(wiremock::matchers::body_string_contains("fallback-model"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: Some("fallback-model".to_string()),
        timeout: Duration::from_secs(5),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "test-key")
        .await
        .expect("Fallback model should succeed");

    assert_eq!(res.detected_language, "en");
}

#[tokio::test]
async fn test_json_parse_retry_success() {
    let mock_server = MockServer::start().await;

    // First call returns malformed JSON
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response("I am not valid JSON at all!")))
        .up_to_n_times(1)
        .mount(&mock_server)
        .await;

    // Retry call returns valid JSON
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "test-key")
        .await
        .expect("JSON retry should succeed");

    assert_eq!(res.detected_language, "en");
}

#[tokio::test]
async fn test_request_timeout() {
    let mock_server = MockServer::start().await;

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(mock_openai_response(VALID_SHARPEN_JSON))
                .set_delay(Duration::from_millis(500)),
        )
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_millis(100),
    };

    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let err = client
        .complete_prompt(messages, "test-key")
        .await
        .unwrap_err();

    assert_eq!(err, ProviderError::Timeout);
}

#[tokio::test]
async fn test_validate_connection_openrouter_success() {
    let mock_server = MockServer::start().await;

    Mock::given(method("GET"))
        .and(path("/auth/key"))
        .and(header("authorization", "Bearer test-openrouter-key"))
        .and(header("http-referer", "https://getexord.xyz"))
        .and(header("x-title", "Exord"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "data": { "label": "test", "usage": 0, "limit": null, "is_free_tier": true }
        })))
        .mount(&mock_server)
        .await;

    let http_client = reqwest::Client::new();
    let res = exord_lib::provider::client::validate_provider_connection(
        &http_client,
        "openrouter",
        &mock_server.uri(),
        Some("test-openrouter-key"),
    )
    .await;

    assert_eq!(res, Ok(true));
}

#[tokio::test]
async fn test_validate_connection_openrouter_401_unauthorized() {
    let mock_server = MockServer::start().await;

    Mock::given(method("GET"))
        .and(path("/auth/key"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&mock_server)
        .await;

    let http_client = reqwest::Client::new();
    let res = exord_lib::provider::client::validate_provider_connection(
        &http_client,
        "openrouter",
        &mock_server.uri(),
        Some("invalid-key"),
    )
    .await;

    assert_eq!(res, Err("Invalid API key (401 Unauthorized)".to_string()));
}

#[tokio::test]
async fn test_validate_connection_402_payment_required() {
    let mock_server = MockServer::start().await;

    Mock::given(method("GET"))
        .and(path("/models"))
        .respond_with(ResponseTemplate::new(402))
        .mount(&mock_server)
        .await;

    let http_client = reqwest::Client::new();
    let res = exord_lib::provider::client::validate_provider_connection(
        &http_client,
        "openai",
        &mock_server.uri(),
        Some("test-key"),
    )
    .await;

    assert_eq!(
        res,
        Err("Account has insufficient credits / balance required".to_string())
    );
}

#[tokio::test]
async fn test_validate_connection_generic_models_success() {
    let mock_server = MockServer::start().await;

    Mock::given(method("GET"))
        .and(path("/models"))
        .and(header("authorization", "Bearer test-groq-key"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "data": [{ "id": "llama-3.3-70b" }]
        })))
        .mount(&mock_server)
        .await;

    let http_client = reqwest::Client::new();
    let res = exord_lib::provider::client::validate_provider_connection(
        &http_client,
        "groq",
        &mock_server.uri(),
        Some("test-groq-key"),
    )
    .await;

    assert_eq!(res, Ok(true));
}

#[tokio::test]
async fn test_pool_429_cooldown_rotates_immediately_without_sleeping() {
    let mock_server = MockServer::start().await;
    let key1 = "pool-429-key-alpha-unique".to_string();
    let key2 = "pool-429-key-beta-unique".to_string();

    // Key 1 returns 429 with Retry-After: 30
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer pool-429-key-alpha-unique"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "30"))
        .expect(1)
        .mount(&mock_server)
        .await;

    // Key 2 succeeds
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer pool-429-key-beta-unique"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .expect(2)
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: Some("fallback-model".to_string()),
        timeout: Duration::from_secs(5),
    };
    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    // First call: Key 1 returns 429 (once, no sleep), immediately rotates to Key 2 -> 200
    let start = std::time::Instant::now();
    let res1 = client
        .complete_prompt_with_pool(messages.clone(), &[key1.clone(), key2.clone()])
        .await
        .expect("Pool rotation should succeed on key 2");
    assert!(
        start.elapsed() < Duration::from_millis(800),
        "Pool rotation must not sleep 1s on rate-limited key"
    );
    assert_eq!(res1.candidates[0].prompt, "Fix null pointer in auth module");

    // Second call: Key 1 is still on cooldown so it is skipped completely (expect(1) holds!)
    let res2 = client
        .complete_prompt_with_pool(messages, &[key1, key2])
        .await
        .expect("Second call should skip cooled-down key 1 and use key 2");
    assert_eq!(res2.candidates[0].prompt, "Fix null pointer in auth module");
}

#[tokio::test]
async fn test_pool_401_skips_fallback_for_invalid_key_and_rotates() {
    let mock_server = MockServer::start().await;
    let bad_key = "pool-401-bad-key-unique".to_string();
    let good_key = "pool-401-good-key-unique".to_string();

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer pool-401-bad-key-unique"))
        .respond_with(ResponseTemplate::new(401).set_body_json(serde_json::json!({
            "error": { "message": "Invalid API key provided" }
        })))
        .expect(1)
        .mount(&mock_server)
        .await;

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer pool-401-good-key-unique"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .expect(1)
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: Some("fallback-model".to_string()),
        timeout: Duration::from_secs(5),
    };
    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt_with_pool(messages, &[bad_key, good_key])
        .await
        .expect("Pool should rotate past 401 key to good key");
    assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
}

#[tokio::test]
async fn test_structured_array_content_response_parses() {
    let mock_server = MockServer::start().await;

    let array_response = serde_json::json!({
        "id": "chatcmpl-arr",
        "choices": [{
            "index": 0,
            "message": {
                "role": "assistant",
                "content": [
                    { "type": "text", "text": VALID_SHARPEN_JSON }
                ]
            }
        }]
    });

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(array_response))
        .mount(&mock_server)
        .await;

    let config = ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "primary-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    };
    let client = ProviderClient::new(config).expect("Client creation failed");
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = client
        .complete_prompt(messages, "struct-content-test-key")
        .await
        .expect("Array content parts should parse");
    assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
}

#[tokio::test]
async fn test_single_provider_failover_on_403_401_and_timeout_to_fallback_model() {
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    // Case A: 403 Forbidden on primary -> immediately fails over to fallback model -> 200
    {
        let mock_server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("primary-model"))
            .respond_with(ResponseTemplate::new(403))
            .expect(1)
            .mount(&mock_server)
            .await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("fallback-model"))
            .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
            .expect(1)
            .mount(&mock_server)
            .await;

        let targets = vec![FailoverProviderTarget {
            provider_id: "openai".to_string(),
            base_url: mock_server.uri(),
            primary_model: "primary-model".to_string(),
            fallback_model: Some("fallback-model".to_string()),
            keys: vec![PoolKey::from("failover-single-403-key")],
        }];
        let res = complete_prompt_with_provider_failover(&targets, messages.clone(), Duration::from_secs(2))
            .await
            .expect("403 on primary should fail over to fallback model");
        assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
    }

    // Case B: 401 Unauthorized on primary -> immediately fails over to fallback model -> 200
    {
        let mock_server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("primary-model"))
            .respond_with(ResponseTemplate::new(401))
            .expect(1)
            .mount(&mock_server)
            .await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("fallback-model"))
            .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
            .expect(1)
            .mount(&mock_server)
            .await;

        let targets = vec![FailoverProviderTarget {
            provider_id: "openrouter".to_string(),
            base_url: mock_server.uri(),
            primary_model: "primary-model".to_string(),
            fallback_model: Some("fallback-model".to_string()),
            keys: vec![PoolKey::from("failover-single-401-key")],
        }];
        let res = complete_prompt_with_provider_failover(&targets, messages.clone(), Duration::from_secs(2))
            .await
            .expect("401 on primary should fail over to fallback model");
        assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
    }

    // Case C: Timeout on primary -> fails over to fallback model -> 200
    {
        let mock_server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("primary-model"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(mock_openai_response(VALID_SHARPEN_JSON))
                    .set_delay(Duration::from_millis(300)),
            )
            .expect(1)
            .mount(&mock_server)
            .await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .and(wiremock::matchers::body_string_contains("fallback-model"))
            .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
            .expect(1)
            .mount(&mock_server)
            .await;

        let targets = vec![FailoverProviderTarget {
            provider_id: "openai".to_string(),
            base_url: mock_server.uri(),
            primary_model: "primary-model".to_string(),
            fallback_model: Some("fallback-model".to_string()),
            keys: vec![PoolKey::from("failover-single-timeout-key")],
        }];
        let res = complete_prompt_with_provider_failover(&targets, messages, Duration::from_millis(120))
            .await
            .expect("Timeout on primary should fail over to fallback model");
        assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
    }
}

#[tokio::test]
async fn test_multi_provider_failover_primary_to_fallback_across_profiles() {
    let provider1 = MockServer::start().await;
    let provider2 = MockServer::start().await;
    let provider3 = MockServer::start().await;

    // Provider 1 (active): Primary -> 429, Fallback -> 503 (only receives provider-1 key)
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer key-provider-alpha-unique"))
        .and(wiremock::matchers::body_string_contains("p1-primary"))
        .respond_with(ResponseTemplate::new(429))
        .expect(1)
        .mount(&provider1)
        .await;
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer key-provider-alpha-unique"))
        .and(wiremock::matchers::body_string_contains("p1-fallback"))
        .respond_with(ResponseTemplate::new(503))
        .expect(1)
        .mount(&provider1)
        .await;

    // Provider 2: Primary -> 500, Fallback -> 200 (only receives provider-2 key)
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer key-provider-beta-unique"))
        .and(wiremock::matchers::body_string_contains("p2-primary"))
        .respond_with(ResponseTemplate::new(500))
        .expect(1)
        .mount(&provider2)
        .await;
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(header("authorization", "Bearer key-provider-beta-unique"))
        .and(wiremock::matchers::body_string_contains("p2-fallback"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .expect(1)
        .mount(&provider2)
        .await;

    // Provider 3 should NOT be reached since Provider 2 Fallback succeeded
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .expect(0)
        .mount(&provider3)
        .await;

    let targets = vec![
        FailoverProviderTarget {
            provider_id: "openrouter".to_string(),
            base_url: provider1.uri(),
            primary_model: "p1-primary".to_string(),
            fallback_model: Some("p1-fallback".to_string()),
            keys: vec![PoolKey::from("key-provider-alpha-unique")],
        },
        FailoverProviderTarget {
            provider_id: "openai".to_string(),
            base_url: provider2.uri(),
            primary_model: "p2-primary".to_string(),
            fallback_model: Some("p2-fallback".to_string()),
            keys: vec![PoolKey::from("key-provider-beta-unique")],
        },
        FailoverProviderTarget {
            provider_id: "groq".to_string(),
            base_url: provider3.uri(),
            primary_model: "p3-primary".to_string(),
            fallback_model: None,
            keys: vec![PoolKey::from("key-provider-gamma-unique")],
        },
    ];

    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let res = complete_prompt_with_provider_failover(&targets, messages, Duration::from_secs(2))
        .await
        .expect("Should fail over from Provider 1 (429/503) to Provider 2 Fallback (200)");
    assert_eq!(res.candidates[0].prompt, "Fix null pointer in auth module");
}


#[tokio::test]
async fn test_failover_tries_at_most_max_targets() {
    let mut servers = Vec::new();
    for _ in 0..6 {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .respond_with(ResponseTemplate::new(500))
            .mount(&server)
            .await;
        servers.push(server);
    }

    let targets: Vec<FailoverProviderTarget> = servers
        .iter()
        .enumerate()
        .map(|(i, server)| FailoverProviderTarget {
            provider_id: "custom".to_string(),
            base_url: server.uri(),
            primary_model: format!("model-{i}"),
            fallback_model: None,
            keys: vec![PoolKey::from(format!("key-cap-test-{i}").as_str())],
        })
        .collect();

    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];
    let res = complete_prompt_with_provider_failover(&targets, messages, Duration::from_secs(2)).await;
    assert!(res.is_err());

    let mut contacted = 0;
    for server in &servers {
        if !server.received_requests().await.unwrap_or_default().is_empty() {
            contacted += 1;
        }
    }
    assert!(contacted >= 1);
    assert!(
        contacted <= exord_lib::provider::client::MAX_FAILOVER_TARGETS,
        "only {} providers may be tried, got {contacted}",
        exord_lib::provider::client::MAX_FAILOVER_TARGETS
    );
}

#[tokio::test]
async fn test_failover_chain_has_overall_deadline() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(mock_openai_response(VALID_SHARPEN_JSON))
                .set_delay(Duration::from_secs(10)),
        )
        .mount(&server)
        .await;

    // Three-times-the-timeout budget: 3 x 300 ms, far below the 10 s server delay.
    let targets = vec![FailoverProviderTarget {
        provider_id: "custom".to_string(),
        base_url: server.uri(),
        primary_model: "slow".to_string(),
        fallback_model: None,
        keys: vec![PoolKey::from("key-deadline-test")],
    }];
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    let started = std::time::Instant::now();
    let res =
        complete_prompt_with_provider_failover(&targets, messages, Duration::from_millis(300)).await;
    assert!(matches!(res, Err(ProviderError::Timeout)));
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[tokio::test]
async fn test_temperature_is_dropped_when_the_model_refuses_it() {
    let mock_server = MockServer::start().await;

    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .and(body_partial_json(serde_json::json!({ "temperature": 0.2 })))
        .respond_with(ResponseTemplate::new(400).set_body_json(serde_json::json!({
            "error": { "message": "`temperature` is not supported with this model" }
        })))
        .expect(1)
        .with_priority(1)
        .mount(&mock_server)
        .await;
    Mock::given(method("POST"))
        .and(path("/chat/completions"))
        .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
        .expect(2)
        .mount(&mock_server)
        .await;

    let client = ProviderClient::new(ProviderConfig {
        base_url: mock_server.uri(),
        primary_model: "vendor/fixed-temperature-test-model".to_string(),
        fallback_model: None,
        timeout: Duration::from_secs(5),
    })
    .unwrap();
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: "Fix auth".to_string(),
    }];

    // The refusal is remembered: the second prompt does not repeat the failing request.
    client.complete_prompt(messages.clone(), "key").await.expect("retried without temperature");
    client.complete_prompt(messages, "key").await.expect("sent without temperature");
}

#[tokio::test]
async fn test_claude_and_openai_reasoning_models_get_no_temperature() {
    for model in ["claude-opus-5-6", "anthropic/claude-sonnet-5.5", "gpt-5.2", "openai/o3-mini"] {
        let mock_server = MockServer::start().await;
        Mock::given(method("POST"))
            .respond_with(ResponseTemplate::new(200).set_body_json(mock_openai_response(VALID_SHARPEN_JSON)))
            .mount(&mock_server)
            .await;
        let client = ProviderClient::new(ProviderConfig {
            base_url: mock_server.uri(),
            primary_model: model.to_string(),
            fallback_model: None,
            timeout: Duration::from_secs(5),
        })
        .unwrap();
        let messages = vec![ChatMessage {
            role: "user".to_string(),
            content: "Fix auth".to_string(),
        }];
        client.complete_prompt(messages, "key").await.unwrap();

        let requests = mock_server.received_requests().await.unwrap();
        assert_eq!(requests.len(), 1, "{model}");
        let body: serde_json::Value = requests[0].body_json().unwrap();
        assert!(body.get("temperature").is_none(), "{model}");
    }
}
