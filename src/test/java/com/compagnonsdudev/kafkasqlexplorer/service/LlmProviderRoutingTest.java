// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;

class LlmProviderRoutingTest {

    @Test
    void v1UrlJoinsGeminiOpenAiCompatWithoutInsertingV1() {
        ClaudeConfig gemini = new ClaudeConfig();
        gemini.setProvider(ClaudeConfig.Provider.GEMINI);
        gemini.setBaseUrl("");

        assertEquals(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            LlmHttpSupport.v1Url(gemini, "chat/completions"));

        gemini.setBaseUrl("https://generativelanguage.googleapis.com/v1beta/openai/");
        assertEquals(
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            LlmHttpSupport.v1Url(gemini, "chat/completions"));
    }

    @Test
    void v1UrlJoinsOpenAiAndOpenRouterAsExpected() {
        ClaudeConfig openai = new ClaudeConfig();
        openai.setProvider(ClaudeConfig.Provider.OPENAI);
        openai.setBaseUrl("");
        assertEquals("https://api.openai.com/v1/chat/completions",
            LlmHttpSupport.v1Url(openai, "chat/completions"));

        ClaudeConfig openrouter = new ClaudeConfig();
        openrouter.setProvider(ClaudeConfig.Provider.OPENROUTER);
        openrouter.setBaseUrl("");
        assertEquals("https://openrouter.ai/api/v1/chat/completions",
            LlmHttpSupport.v1Url(openrouter, "chat/completions"));

        ClaudeConfig mistral = new ClaudeConfig();
        mistral.setProvider(ClaudeConfig.Provider.MISTRAL);
        mistral.setBaseUrl("");
        assertEquals("https://api.mistral.ai/v1/chat/completions",
            LlmHttpSupport.v1Url(mistral, "chat/completions"));
    }

    @Test
    void factoryCreatesOpenAiCompatibleClientForOpenAiGeminiAndMistral() {
        ClaudeConfig openai = new ClaudeConfig();
        openai.setProvider(ClaudeConfig.Provider.OPENAI);
        assertInstanceOf(OpenAiCompatibleLlmClient.class, LlmClientFactory.create(openai));

        ClaudeConfig gemini = new ClaudeConfig();
        gemini.setProvider(ClaudeConfig.Provider.GEMINI);
        assertInstanceOf(OpenAiCompatibleLlmClient.class, LlmClientFactory.create(gemini));

        ClaudeConfig mistral = new ClaudeConfig();
        mistral.setProvider(ClaudeConfig.Provider.MISTRAL);
        assertInstanceOf(OpenAiCompatibleLlmClient.class, LlmClientFactory.create(mistral));
    }
}
