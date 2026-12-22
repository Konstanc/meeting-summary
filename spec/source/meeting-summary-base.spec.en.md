## **What Needs to Be Done**

After a meeting, the team is left with a text transcript of the conversation. To recall what was agreed and who is responsible for what, they have to reread it in full.

Build a small web application that solves this problem. The user pastes the meeting text and receives a brief summary with a list of tasks.

You are free to choose the tech stack.


## **How the Application Should Work**

The page has a field for the meeting text and a button to start processing.

* If the field is empty or contains only whitespace, the application explains to the user that they need to enter text. No request is sent to the server.
* After the button is clicked, the client sends the text to the server. The server calls a language model and returns the result to the client. The project uses OpenCode's OpenAI-compatible API instead of the frontier models from OpenAI, Anthropic, or DeepSeek because the author cannot use those other provider subscriptions.
* While the request is in progress, the user sees a loading indicator.
* The result is displayed in two sections — a brief meeting summary and a list of tasks.
* If no tasks were discussed at the meeting, the application explicitly says so.
* Owners and deadlines should be included only if they were mentioned at the meeting.
* If an error occurs during processing, the user sees a clear message and can retry the request. The entered text is preserved.

## **Example**

The user pastes the meeting text.

> We agreed to release the first version on Friday. Anya will prepare the mockup, and Boris will check the form.

The application returns roughly the following result.

### **Meeting Summary**

The team agreed to release the first version on Friday.

### **Tasks**

* Anya — prepare the mockup.
* Boris — check the form.

Wording may vary. Note that Friday is the release date of the first version. The meeting participants did not specify when exactly Anya and Boris should complete their tasks.

## **What to Submit**

A README with instructions on how to run the project.

In the README, describe how to install dependencies and run the application, and which environment variables are needed. Briefly describe the technical decisions you made, the limitations of the current version, and what you would improve if you had more time.
