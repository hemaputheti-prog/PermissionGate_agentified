export const ACTION_CATEGORIES = [
  { id: "file_operations", label: "File operations" },
  { id: "communication", label: "Communication" },
  { id: "web_operations", label: "Web operations" },
  { id: "data_operations", label: "Data operations" },
  { id: "financial_operations", label: "Financial operations" },
  { id: "system_operations", label: "System operations" },
  { id: "custom", label: "Custom" }
];

export const ACTION_TEMPLATES = [
  { name: "Read File", identifier: "read_file", category: "file_operations", description: "Read the contents of a file." },
  { name: "Create File", identifier: "create_file", category: "file_operations", description: "Create a new file with supplied contents." },
  { name: "Modify File", identifier: "modify_file", category: "file_operations", description: "Change the contents of an existing file." },
  { name: "Delete File", identifier: "delete_file", category: "file_operations", description: "Remove a file from storage." },
  { name: "Draft Email", identifier: "draft_email", category: "communication", description: "Prepare an email draft without sending it." },
  { name: "Send Email", identifier: "send_email", category: "communication", description: "Send an email to one or more recipients." },
  { name: "Send Notification", identifier: "send_notification", category: "communication", description: "Send a notification to a configured destination." },
  { name: "Search Website", identifier: "search_website", category: "web_operations", description: "Search publicly available website content." },
  { name: "Read Webpage", identifier: "read_webpage", category: "web_operations", description: "Read a webpage at a supplied URL." },
  { name: "Submit Web Form", identifier: "submit_web_form", category: "web_operations", description: "Submit data through a website form." },
  { name: "Read Database", identifier: "read_database", category: "data_operations", description: "Read records from a configured data source." },
  { name: "Modify Database", identifier: "modify_database", category: "data_operations", description: "Change records in a configured data source." },
  { name: "Delete Database Records", identifier: "delete_database_records", category: "data_operations", description: "Remove records from a configured data source." },
  { name: "View Transaction", identifier: "view_transaction", category: "financial_operations", description: "View transaction details without changing them." },
  { name: "Initiate Payment", identifier: "initiate_payment", category: "financial_operations", description: "Start a payment request for review." },
  { name: "Confirm Purchase", identifier: "confirm_purchase", category: "financial_operations", description: "Confirm a purchase request." },
  { name: "Execute Command", identifier: "execute_command", category: "system_operations", description: "Run a command in a configured environment." },
  { name: "Modify Configuration", identifier: "modify_configuration", category: "system_operations", description: "Change a system or application setting." },
  { name: "Access Environment Variables", identifier: "access_environment_variables", category: "system_operations", description: "Read environment variable values." }
];
