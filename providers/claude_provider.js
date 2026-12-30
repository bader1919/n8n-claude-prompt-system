const axios = require('axios');
const BaseProvider = require('./base_provider');
const { ErrorHandler, ValidationError } = require('../core/error_handler');

const DEFAULT_MODEL = 'claude-haiku-5-5';

// USD per million tokens
const MODEL_PRICING = {
    'claude-haiku-5-5': { input: 0.10, output: 0.50, long: { above: 100000, input: 0.50, output: 2.50 } },
    'claude-sonnet-5-6': { input: 2.00, output: 10.00 },
    'claude-opus-5-6': { input: 4.00, output: 20.00 }
};

class ClaudeProvider extends BaseProvider {
    constructor(apiKey, options = {}) {
        super();
        this.apiKey = apiKey;
        this.apiUrl = 'https://api.anthropic.com/v1/messages';
        this.apiVersion = '2023-06-01';
        this.errorHandler = new ErrorHandler(options.errorHandler || {});
        this.rateLimiter = this.createRateLimiter();

        if (!this.apiKey) {
            throw new ValidationError('Claude API key is required');
        }
    }

    /**
   * Create simple rate limiter to prevent API abuse
   */
    createRateLimiter() {
        const requests = [];
        const maxRequests = 50; // Requests per minute
        const windowMs = 60 * 1000; // 1 minute

        return {
            checkLimit: () => {
                const now = Date.now();
                // Remove old requests outside the window
                while (requests.length > 0 && requests[0] < now - windowMs) {
                    requests.shift();
                }

                if (requests.length >= maxRequests) {
                    const error = new Error('Rate limit exceeded');
                    error.name = 'RateLimitError';
                    throw error;
                }

                requests.push(now);
            }
        };
    }

    /**
   * Generate completion using modern Claude Messages API
   */
    async generateCompletion(prompt, options = {}) {
        try {
            // Check rate limit
            this.rateLimiter.checkLimit();

            // Validate input (never rewrite the prompt)
            if (typeof prompt !== 'string' || prompt.trim().length === 0) {
                throw new ValidationError('Prompt cannot be empty');
            }

            if (prompt.length > 200000) {
                throw new ValidationError('Prompt exceeds maximum length of 200,000 characters');
            }

            // Prepare request data for Messages API
            // No temperature: claude-haiku-5-5 rejects non-default values
            const requestData = {
                model: options.model || DEFAULT_MODEL,
                max_tokens: Math.min(options.maxTokens || 4096, 16000),
                messages: [{ role: 'user', content: prompt }]
            };

            // Add system prompt if provided
            if (options.systemPrompt) {
                requestData.system = options.systemPrompt;
            }

            // Add stop sequences if provided
            if (options.stopSequences && Array.isArray(options.stopSequences)) {
                requestData.stop_sequences = options.stopSequences.slice(0, 4); // Max 4 stop sequences
            }

            const startTime = Date.now();
            const response = await axios.post(
                this.apiUrl,
                requestData,
                {
                    headers: {
                        'x-api-key': this.apiKey,
                        'Content-Type': 'application/json',
                        'anthropic-version': this.apiVersion
                    },
                    timeout: options.timeout || 30000, // 30 second timeout
                    validateStatus: (status) => status < 500 // Don't throw on 4xx errors
                }
            );

            const responseTime = Date.now() - startTime;

            // Handle error responses
            if (response.status >= 400) {
                this.handleApiError(response);
            }

            if (!response.data || !response.data.content || !Array.isArray(response.data.content)) {
                throw new Error('Invalid response format from Claude API');
            }

            if (response.data.stop_reason === 'refusal') {
                throw new Error('Claude declined this request');
            }

            // Extract text content from response
            const textContent = response.data.content
                .filter(item => item.type === 'text')
                .map(item => item.text)
                .join('');

            if (!textContent) {
                throw new Error('No text content returned from Claude API');
            }

            // Calculate usage metrics
            const inputTokens = response.data.usage?.input_tokens || 0;
            const outputTokens = response.data.usage?.output_tokens || 0;
            const totalTokens = inputTokens + outputTokens;

            return {
                content: textContent,
                model: response.data.model,
                usage: {
                    inputTokens,
                    outputTokens,
                    totalTokens
                },
                cost: this.calculateCost(inputTokens, outputTokens, response.data.model),
                responseTime,
                finishReason: response.data.stop_reason
            };

        } catch (error) {
            // Handle and log errors securely
            const handledError = this.errorHandler.handleError(error);

            // Re-throw with additional context
            const claudeError = new Error(handledError.message);
            claudeError.name = handledError.type;
            claudeError.originalError = error;
            claudeError.provider = 'claude';

            throw claudeError;
        }
    }

    /**
   * Handle API error responses
   */
    handleApiError(response) {
        const errorData = response.data?.error;
        let errorMessage = 'Claude API request failed';

        if (errorData) {
            switch (errorData.type) {
            case 'invalid_request_error':
                errorMessage = 'Invalid request to Claude API';
                break;
            case 'authentication_error':
                errorMessage = 'Authentication failed with Claude API';
                break;
            case 'permission_error':
                errorMessage = 'Permission denied by Claude API';
                break;
            case 'not_found_error':
                errorMessage = 'Requested resource not found';
                break;
            case 'rate_limit_error':
                errorMessage = 'Rate limit exceeded for Claude API';
                break;
            case 'api_error':
                errorMessage = 'Internal error from Claude API';
                break;
            case 'overloaded_error':
                errorMessage = 'Claude API is temporarily overloaded';
                break;
            default:
                errorMessage = errorData.message || errorMessage;
            }
        }

        const error = new Error(errorMessage);
        error.status = response.status;
        error.type = errorData?.type || 'api_error';

        throw error;
    }

    /**
   * Calculate cost based on model and token usage
   */
    calculateCost(inputTokens, outputTokens, model) {
        const pricing = MODEL_PRICING[model] || MODEL_PRICING[DEFAULT_MODEL];
        // Haiku 5.5 has a higher rate for prompts above 100K tokens
        const rate = pricing.long && inputTokens > pricing.long.above ? pricing.long : pricing;

        return (inputTokens / 1000000) * rate.input + (outputTokens / 1000000) * rate.output;
    }

    /**
   * Get available models
   */
    getAvailableModels() {
        return Object.keys(MODEL_PRICING);
    }

    /**
   * Validate API key format
   */
    validateApiKey() {
        if (!this.apiKey) {
            return false;
        }

        // Anthropic API keys start with 'sk-ant-'
        return this.apiKey.startsWith('sk-ant-') && this.apiKey.length > 20;
    }

    /**
   * Test API connection
   */
    async testConnection() {
        try {
            const response = await this.generateCompletion('Hello', {
                maxTokens: 1024
            });
            return {
                success: true,
                model: response.model,
                responseTime: response.responseTime
            };
        } catch (error) {
            return {
                success: false,
                error: error.message
            };
        }
    }
}

module.exports = ClaudeProvider;
