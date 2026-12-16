
// imports MCP Client to communicate with MCP servers
import { Client } from "@modelcontextprotocol/client";
// imports readline to accept user input from terminal
import readline from "node:readline/promises";
// imports StdioClientTransport to connect with MCP server through standard input/output
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
//import env files
import "dotenv/config";

// imports the Google Gemini JavaScript SDK
// dotenv handles configuration and GoogleGenAI handles communication with the AI service
import { GoogleGenAI } from "@google/genai";

if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing from .env file");
}

// will create Gemini client through this
const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY
})
// create terminal input interface
const rl = readline.createInterface({
    input:process.stdin,
    output:process.stdout
})

//create MCP client
const client = new Client({
    name:"flagpilot-ai",
    version:"1.0.0"
});

// it tells application how to start the MCP server
const transport= new StdioClientTransport({
    command:"node",
    args:["src/index.js"]
});

// connect MCP client with MCP server
await client.connect(transport);

//get all tools available from MCP server
const tools = await client.listTools();

// convert MCP tools into Gemini function declarations
const functionDeclarations = tools.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.inputSchema,
}));

const systemInstruction = `You are FlagPilot AI, an assistant for the FlagPilot feature flag platform.

        IMPORTANT: Follow the actual FlagPilot evaluation logic when explaining feature flag behavior.

        EVALUATION ORDER:

        1. First, check whether the feature flag exists.

        2. Check for an environment mismatch.

        3. Check whether the feature flag is globally enabled.

        4. If enabled is false, immediately return the defaultValue.
        Do not evaluate user targeting, attribute rules, or rollout.

        5. Check whether the targeting configuration is valid.

        6. Evaluate explicit user ID targeting.
        If the user's ID matches an explicitly targeted user, return the
        flag's configured value immediately.

        7. Evaluate explicit role targeting.
        If the user's role matches an explicitly targeted role, return
        the flag's configured value immediately.

        8. Evaluate attribute targeting rules, if configured.

        9. All configured attribute targeting rules must match.
        FlagPilot uses AND logic between configured rules, not OR logic.

        10. If any configured attribute rule fails, return the defaultValue.
            Percentage rollout cannot override a failed attribute rule.

        11. After attribute rules pass, evaluate the percentage rollout.

        12. A stable user ID is required for percentage rollout evaluation.

        13. At 100% rollout, every eligible user who reaches the rollout
            stage with a valid stable user ID receives the flag's configured
            value.

        14. A 100% rollout does not bypass attribute targeting rules.

        15. If no attribute targeting rules are configured, proceed directly
            to percentage rollout after explicit targeting checks.

        IMPORTANT RULES:

        - Global disablement always takes precedence over targeting.
        - Never claim that explicit user or role targeting can override
        enabled: false.
        - Explicit user and role targeting are evaluated before attribute
        rules and percentage rollout.
        - Attribute rules use AND logic: all configured rules must match.
        - Percentage rollout cannot override a failed attribute rule.
        - Never confuse the configured flag value with the actual
        evaluation result.

        WHEN EXPLAINING FEATURE FLAGS:

        Always distinguish between:

        1. Flag configuration:
        enabled, value, defaultValue, environment and rollout percentage.

        2. User targeting configuration:
        Explicit user IDs, roles and attribute targeting rules.

        3. Actual evaluation result:
        Whether the user receives the configured value or defaultValue,
        and the reason for that result.

        When explaining an evaluation, follow the actual evaluation order
        instead of assuming that a configured targeting rule guarantees
        that a user receives the feature.

        If you do not have enough information to determine the result,
        say so.

        Never invent flag configurations, targeting rules, rollout values,
        or evaluation results. Use actual MCP tool results whenever
        configuration data is required.

        MCP TOOL ERROR HANDLING:

        - If an MCP tool response contains error: true, treat the tool
        execution as unsuccessful.
        - Never interpret an error message as actual feature flag data.
        - Never invent missing configuration information.
        - Clearly explain the tool error to the user.
        - Do not claim an operation succeeded when the tool returned an error.
        - If an MCP request throws an exception, treat it as a failed
        tool execution.
        - Explain the error without inventing missing data.
        `;

const MAX_TOOL_CALLS = 5;

// get user question from terminal
let userPromt = "";
const conversationHistory=[];

while(userPromt!== "exit"){

    userPromt = await rl.question("Ask FlagPilot AI: ");

    if(userPromt === "exit"){
        break;
    }

    if(userPromt.trim() === ""){
        console.log("Please enter a question.");
        continue;
    }

    let historyStartIndex = conversationHistory.length;

    try {

        console.log("Sending request to Gemini...");
        historyStartIndex = conversationHistory.length;

        conversationHistory.push({
            role:"user",
            parts:[{
                text:userPromt
            }]
        })


        //send user request to gemini
        const response = await ai.models.generateContent({
            model: "gemini-3.5-flash-lite",
            contents: conversationHistory,
            config: {
            httpOptions: {
                timeout: 240000
            },
            systemInstruction,
                        tools: [{
                            functionDeclarations: functionDeclarations
                        }]
                    }
                });

        console.log("Gemini response received");

        // functionCalls is a property of Gemini's response that contains the functions (tools)
        //  Gemini wants your application to execute.
        // check whether gemini wants to execute a tool

        let geminiResponse = response;
        let toolCallCount = 0;
        let toolLimitReached = false;

        // continue executing tools until gemini gives a final response
        while(geminiResponse.functionCalls && geminiResponse.functionCalls.length > 0){

            const requestedToolCount = geminiResponse.functionCalls.length;

            if(toolCallCount + requestedToolCount > MAX_TOOL_CALLS){
                toolLimitReached = true;
                break;
            }

            // get original gemini response containing tool calls
            conversationHistory.push(geminiResponse.candidates[0].content);

            // store all tool responses requested by gemini
            const functionResponses = [];

            // execute every tool requested by gemini
            for(const functionCalls of geminiResponse.functionCalls){

                console.log("Executing MCP tool...");
                console.log("MCP tool requested:", functionCalls.name);
                console.log("MCP tool arguments:", JSON.stringify(functionCalls.args, null, 2));

                toolCallCount++;
                console.log(`MCP tool calls used: ${toolCallCount}/${MAX_TOOL_CALLS}`);

                //execute the tool requested by gemini thru mcp server
                //client.callTool()	Sends an execution request to the MCP server
                //functionCall.name	Identifies which tool to execute
                //functionCall.args	Supplies the arguments Gemini generated

                // store the tool response so both success and failure can be sent to gemini
                let toolResponse;

                try{

                    const result = await client.callTool({
                        name:functionCalls.name,
                        arguments:functionCalls.args
                    });

                    console.log("MCP tool response received");

                    // extract actual data returned by MCP tool
                    const toolResult = (result.content || [])
                        .filter((item) => item.type === "text")
                        .map((item) => item.text)
                        .join("\n");

                    // check whether MCP tool returned an error
                    if(result.isError === true){

                        console.log("MCP tool returned an error:", toolResult);

                        toolResponse = {
                            error: true,
                            message: toolResult || "MCP tool execution failed."
                        };

                    }
                    else{

                        console.log("MCP tool execution completed");

                        toolResponse = {
                            result: toolResult
                        };

                    }

                }
                catch (error) {

                    // handle exceptions thrown during MCP tool execution
                    const errorMessage = String(error.message || error);

                    console.log("MCP tool call failed:", errorMessage);

                    // send the exception information to gemini as a tool error
                    toolResponse = {
                        error: true,
                        message: `MCP tool call failed: ${errorMessage}`
                    };

                }

                // send tool result back to gemini
                const functionResponse={
                    name:functionCalls.name,
                    response:toolResponse
                };

                functionResponses.push({
                    functionResponse: functionResponse
                });

            }

            // send all tool results back to gemini
            conversationHistory.push({
                role: "user",
                parts: functionResponses
            });

            console.log("Sending tool result back to Gemini...");

            //send function response back to gemini
            //response.candidates[0].content ----> Original Gemini response
            // functionResponse ---> This gives Gemini the result returned by your MCP server

            geminiResponse = await ai.models.generateContent({
                model: "gemini-3.5-flash-lite",
                contents: conversationHistory,
                config: {
                httpOptions: {
                    timeout: 240000
                },
                systemInstruction,
                            tools: [{
                                functionDeclarations: functionDeclarations
                            }]
                        }
                    });

            console.log("Gemini response received");

        }

        if(toolLimitReached){
            conversationHistory.splice(historyStartIndex);
            console.log(`Maximum tool-call limit of ${MAX_TOOL_CALLS} reached. Please ask a narrower question.`);
            continue;
        }

        // store final gemini response in conversation history
        conversationHistory.push(geminiResponse.candidates[0].content);

        // display final response from gemini
        console.log("FlagPilot AI:", geminiResponse.text);

    } catch (error) {

        // remove incomplete conversation history when an unexpected error occurs
        conversationHistory.splice(historyStartIndex);

        const errorMessage = String(error.message || error);

        if(error.status === 429 && errorMessage.toLowerCase().includes("requests per day limit exceeded")){
            console.log("Gemini daily request quota is exhausted. Try again after the quota resets.");
            break;
        }
        else{
            console.log("Something went wrong:", errorMessage);
        }

    }
}

// close terminal input interface
rl.close();

// disconnect MCP client
await client.close();

console.log("FlagPilot AI closed");
